// ADR 0004 T1: executes POLICY_MATRIX against real Postgres. Every cell runs
// in its own transaction (rolled back) as the role the Worker uses: app_user
// with a signed user or job context, app_user without a context, or auth_svc.
// "Allowed" means the statement touched the target row; "refused" means zero
// rows or SQLSTATE 42501 (no privilege / row-level security). Any other error
// fails the test: a statement that cannot run proves nothing.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signedContext, testDb } from "../support/db";
import { createWorld, PERSONAS, type Persona, type World } from "../support/world";
import { ACTORS, OPERATIONS, POLICY_MATRIX, type Actor, type Statement } from "./policy-matrix";

let world: World;
const clients = new Map<"app" | "auth", pg.Client>();

beforeAll(async () => {
  world = await createWorld();
  for (const [name, url] of [["app", testDb().appUrl], ["auth", testDb().authUrl]] as const) {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    clients.set(name, client);
  }
});

afterAll(async () => {
  await Promise.all([...clients.values()].map((c) => c.end()));
});

const isPersona = (actor: Actor): actor is Persona => (PERSONAS as readonly string[]).includes(actor);

function connection(name: "app" | "auth"): pg.Client {
  const client = clients.get(name);
  if (!client) throw new Error(`${name} client not connected`);
  return client;
}

async function attempt(actor: Actor, statement: Statement): Promise<boolean> {
  const client = connection(actor === "authSvc" ? "auth" : "app");
  await client.query("begin");
  try {
    if (isPersona(actor)) {
      const ctx = await signedContext({ k: "user", uid: world.users[actor] });
      await client.query("select set_config('app.ctx', $1, true)", [ctx]);
    } else if (actor === "job") {
      const ctx = await signedContext({ k: "job", job: "policy-matrix" });
      await client.query("select set_config('app.ctx', $1, true)", [ctx]);
    }
    const result = await client.query(statement.sql, statement.params);
    return (result.rowCount ?? result.rows.length) > 0;
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return false;
    throw error;
  } finally {
    await client.query("rollback");
  }
}

describe("policy matrix (T1)", () => {
  it("has an entry for every table in public", async () => {
    const { rows } = await connection("app").query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    );
    expect(Object.keys(POLICY_MATRIX).sort()).toEqual(rows.map((r) => r.tablename));
  });

  for (const [table, entry] of Object.entries(POLICY_MATRIX)) {
    describe(table, () => {
      for (const operation of OPERATIONS) {
        const expected = [...(entry.allow[operation] ?? [])].sort();
        it(`${operation}: only ${expected.join(", ") || "nobody"}`, async () => {
          const allowed: Actor[] = [];
          for (const actor of ACTORS) {
            const actorUserId = isPersona(actor) ? world.users[actor] : world.users.board;
            if (await attempt(actor, entry.statements[operation](world, actorUserId))) allowed.push(actor);
          }
          expect(allowed.sort()).toEqual(expected);
        });
      }
    });
  }
});
