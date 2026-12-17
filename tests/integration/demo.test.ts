// M7 below the UI, against real Postgres: the world's building A becomes
// the demo template, app.clone_demo_building copies it for fresh persona
// users, and the copy is checked table by table: every building-scoped
// table is either copied (same rows as the template) or skipped on purpose;
// each persona sees in the copy exactly what their template counterpart
// sees in the template; nobody reaches across copies; the cap recycles the
// oldest copy and the purge deletes it with its users and files (AC13, AC14).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DemoPersonaUsers } from "@/lib/demo";
import {
  cloneDemoBuilding,
  deleteDemoCopy,
  listExpiredDemoCopies,
  loadDemoTemplate,
  type DemoTemplate,
} from "@/server/dal/demo";
import { mapTemplateMembers } from "@/server/demo/personas";
import { purgeDemoCopies } from "@/server/demo/purge";
import { createLogger } from "@/server/platform/logger";
import { asActor, asUser, ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, type World } from "../support/world";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let w: World;
let template: DemoTemplate;

/** Building-scoped tables the clone copies, with the template rows it takes. */
const COPIED: Record<string, string> = {
  units: "true",
  memberships: "status = 'active'",
  unit_owners: "membership_id in (select id from memberships where status = 'active')",
  documents: "deleted_at is null",
  document_pages: "true",
  chunks: "true",
  ingest_steps: "status in ('done', 'failed', 'skipped')",
  extracted_fields: "true",
  resolutions: "true",
  contracts: "true",
  inspections: "true",
  obligations: "true",
  announcements: "true",
  requests: "true",
  request_messages: "true",
  request_reads: "true",
};

/** Building-scoped tables the clone leaves out, and why (migration header). */
const SKIPPED = [
  "invites", // codes are secrets
  "audit_log", // the copy starts its own trail (one demo.create row)
  "ai_calls", // each copy has its own spend
  "budget_counters",
  "batch_items", // in-flight API work
  "conversations", // private to their author
  "messages",
  "mcp_connections", // personal grants
  "demo_copies", // the copy's own row is written by the clone itself
];

async function newUser(name: string): Promise<string> {
  const id = randomUUID();
  await ownerQuery(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
    id,
    name,
    `${id}@demo.invalid`,
  ]);
  return id;
}

/** Persona users for one copy, and the clone's member map. */
async function personasFor(t: DemoTemplate) {
  const slots = mapTemplateMembers(t.members);
  if (!slots) throw new Error("world building A does not fit the personas");
  const personas: DemoPersonaUsers = [];
  const map: { from: string; to: string }[] = [];
  for (const slot of slots) {
    const userId = await newUser(slot.key);
    personas.push({ key: slot.key, userId });
    map.push({ from: slot.templateUserId, to: userId });
  }
  const userOf = (key: string) => {
    const persona = personas.find((p) => p.key === key);
    if (!persona) throw new Error(`no persona ${key}`);
    return persona.userId;
  };
  return { personas, map, userOf };
}

const STORY_DATE = "2026-11-15";

const cloneResult = (
  p: Awaited<ReturnType<typeof personasFor>>,
  maxActiveCopies = 100,
  storyDate = STORY_DATE,
) =>
  cloneDemoBuilding({
    templateId: template.templateId,
    map: p.map,
    personas: p.personas,
    ttlHours: 24,
    maxActiveCopies,
    storyDate,
  });

async function clone(p: Awaited<ReturnType<typeof personasFor>>, maxActiveCopies = 100) {
  const result = await cloneResult(p, maxActiveCopies);
  if (!result.ok) throw new Error(result.code);
  return result;
}

/** Ages every live copy past the 30-minute recycling floor (security review M2). */
const ageLiveCopies = () =>
  ownerQuery(
    "update demo_copies set created_at = created_at - interval '1 hour' where expires_at > now()",
  );

const visibleTitles = (userId: string, buildingId: string) =>
  asUser(userId, (c) =>
    c
      .query<{ title: string }>(
        "select title from documents where building_id = $1 order by title",
        [buildingId],
      )
      .then((r) => r.rows.map((row) => row.title)),
  );

beforeAll(async () => {
  w = await createWorld();
  await ownerQuery("update buildings set is_demo_template = false where is_demo_template");
  await ownerQuery("update buildings set is_demo_template = true where id = $1", [w.buildingA]);
  const loaded = await loadDemoTemplate();
  if (!loaded) throw new Error("template not found");
  template = loaded;
});

afterAll(async () => {
  await ownerQuery("update buildings set is_demo_template = false where id = $1", [w.buildingA]);
});

describe("named job contexts (security review L9)", () => {
  it("refuses a demo function to another job's context", async () => {
    await expect(
      asActor({ k: "job", job: "retention" }, (c) => c.query("select * from app.demo_template()")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asActor({ k: "job", job: "demo.clone" }, (c) =>
        c.query("select * from app.purge_retention('365 days')"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the demo template", () => {
  it("is found with its active members and their unit labels", () => {
    expect(template.templateId).toBe(w.buildingA);
    expect(template.members).toHaveLength(3);
    expect(template.members).toContainEqual({
      userId: w.users.owner,
      role: "owner",
      unitLabels: ["12"],
    });
  });

  it("is refused to a user context", async () => {
    await expect(
      asUser(w.users.board, (c) => c.query("select * from app.demo_template()")),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("a private copy", () => {
  let copy: string;
  let p: Awaited<ReturnType<typeof personasFor>>;

  beforeAll(async () => {
    p = await personasFor(template);
    copy = (await clone(p)).buildingId;
  });

  it("classifies every building-scoped table as copied or skipped", async () => {
    const rows = await ownerQuery<{ table_name: string }>(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'building_id'`,
    );
    const tables = rows.map((r) => r.table_name).sort();
    expect(tables).toEqual([...Object.keys(COPIED), ...SKIPPED].sort());
  });

  it("copies every copied table row for row", async () => {
    for (const [table, filter] of Object.entries(COPIED)) {
      const [counts] = await ownerQuery<{ template: number; copy: number }>(
        `select (select count(*) from ${table} where building_id = $1 and ${filter})::int as template,
                (select count(*) from ${table} where building_id = $2)::int as copy`,
        [w.buildingA, copy],
      );
      expect(counts?.copy, table).toBe(counts?.template);
      expect(counts?.template).toBeGreaterThan(0);
    }
  });

  it("gives every copied row an RFC 9562 id, as the app's zod schemas require", async () => {
    // A derived id that is not version 4 / variant 10 fails z.uuid(): stored
    // citations would drop out of a reloaded answer and document URLs 404.
    for (const table of Object.keys(COPIED)) {
      const [row] = await ownerQuery<{ id: string | null }>(
        `select min(id::text) as id from ${table}
          where building_id = $1
            and id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
        [copy],
      );
      expect(row?.id, table).toBeNull();
    }
  });

  it("skips the skipped tables, except its own trail and row", async () => {
    for (const table of SKIPPED) {
      const [row] = await ownerQuery<{ n: number }>(
        `select count(*)::int as n from ${table} where building_id = $1`,
        [copy],
      );
      const expected = table === "audit_log" || table === "demo_copies" ? 1 : 0;
      expect({ table, n: row?.n }).toEqual({ table, n: expected });
    }
  });

  it("shares the template's files instead of copying them", async () => {
    const [row] = await ownerQuery<{ foreign: number }>(
      `select count(*)::int as foreign from documents
        where building_id = $1 and file_key not in
              (select file_key from documents where building_id = $2)`,
      [copy, w.buildingA],
    );
    expect(row?.foreign).toBe(0);
  });

  it("keeps every document's audience: each persona sees what their counterpart sees", async () => {
    const pairs = [
      [w.users.board, p.userOf("marek")],
      [w.users.owner, p.userOf("jana")],
      [w.users.otherOwner, p.userOf("petr")],
    ] as const;
    for (const [templateUser, persona] of pairs) {
      expect(await visibleTitles(persona, copy)).toEqual(
        await visibleTitles(templateUser, w.buildingA),
      );
    }
    // Jana's unit letter is not Petr's.
    expect((await visibleTitles(p.userOf("jana"), copy)).length).toBeGreaterThan(
      (await visibleTitles(p.userOf("petr"), copy)).length,
    );
  });

  it("lists its personas and expiry to its members only", async () => {
    const read = (userId: string) =>
      asUser(userId, (c) =>
        c
          .query("select personas from demo_copies where building_id = $1", [copy])
          .then((r) => r.rowCount),
      );
    expect(await read(p.userOf("jana"))).toBe(1);
    expect(await read(w.users.owner)).toBe(0);
  });

  it("is not reachable from the template, another copy or the outside", async () => {
    const other = await personasFor(template);
    const otherCopy = (await clone(other)).buildingId;
    expect(await visibleTitles(p.userOf("marek"), otherCopy)).toEqual([]);
    expect(await visibleTitles(other.userOf("marek"), copy)).toEqual([]);
    expect(await visibleTitles(w.users.board, copy)).toEqual([]);
    expect(await visibleTitles(w.users.outsider, copy)).toEqual([]);
  });

  it("refuses a member map that does not match the template", async () => {
    const q = await personasFor(template);
    await expect(
      cloneDemoBuilding({
        templateId: template.templateId,
        map: q.map.slice(1),
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
        storyDate: STORY_DATE,
      }),
    ).rejects.toThrow(/persona map/);
    // Users already in a building cannot become personas.
    await expect(
      cloneDemoBuilding({
        templateId: template.templateId,
        map: q.map.map((pair, i) => (i === 0 ? { ...pair, to: p.userOf("marek") } : pair)),
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
        storyDate: STORY_DATE,
      }),
    ).rejects.toThrow(/persona map/);
  });

  it("refuses to clone a building that is not the template", async () => {
    const q = await personasFor(template);
    await expect(
      cloneDemoBuilding({
        templateId: copy,
        map: q.map,
        personas: q.personas,
        ttlHours: 24,
        maxActiveCopies: 100,
        storyDate: STORY_DATE,
      }),
    ).rejects.toThrow(/not the demo template/);
  });

  it("moves deadlines by the days since the story date and activity to the clone's moment (M-11)", async () => {
    const storyDate = "2026-01-01";
    const result = await cloneResult(await personasFor(template), 100, storyDate);
    if (!result.ok) throw new Error(result.code);
    const [shift] = await ownerQuery<{ days: number }>(
      "select ((now() at time zone 'Europe/Prague')::date - $1::date)::int as days",
      [storyDate],
    );
    const pairs = await ownerQuery<{ template_due: string; copy_due: string }>(
      `select t.due_on::text as template_due, (c.due_on - $3::int)::text as copy_due
         from obligations t
         join obligations c on c.building_id = $2 and c.entity_key is not distinct from t.entity_key
                           and c.title = t.title
        where t.building_id = $1`,
      [w.buildingA, result.buildingId, shift?.days],
    );
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) expect(pair.copy_due).toBe(pair.template_due);
    // Facts quoted from documents stay as written.
    const [facts] = await ownerQuery<{ same: boolean }>(
      `select (select array_agg(performed_on order by performed_on) from inspections where building_id = $1)
            = (select array_agg(performed_on order by performed_on) from inspections where building_id = $2)
              as same`,
      [w.buildingA, result.buildingId],
    );
    expect(facts?.same).toBe(true);
    const [latest] = await ownerQuery<{ ago: number }>(
      `select extract(epoch from now() - max(last_activity_at))::int as ago
         from requests where building_id = $1`,
      [result.buildingId],
    );
    expect(latest?.ago).toBeGreaterThanOrEqual(0);
    expect(latest?.ago).toBeLessThan(5);
  });
});

describe("the cap and the purge", () => {
  it("never recycles a copy younger than 30 minutes: the demo is full instead (M2)", async () => {
    // Copies of earlier runs live 24 h and are old enough to recycle: expire
    // them, so every live copy is a young one.
    await ownerQuery(
      `update demo_copies set expires_at = now()
        where expires_at > now() and created_at < now() - interval '30 minutes'`,
    );
    await clone(await personasFor(template));
    const [live] = await ownerQuery<{ n: number }>(
      "select count(*)::int as n from demo_copies where expires_at > now()",
    );
    const q = await personasFor(template);
    const fresh = await ownerQuery<{ n: number }>(
      `select count(*)::int as n from demo_copies
        where expires_at > now() and created_at > now() - interval '30 minutes'`,
    );
    expect(fresh[0]?.n).toBeGreaterThan(0);
    expect(await cloneResult(q, live?.n ?? 1)).toEqual({ ok: false, code: "demo_full" });
    const [after] = await ownerQuery<{ n: number }>(
      "select count(*)::int as n from demo_copies where expires_at > now()",
    );
    expect(after?.n).toBe(live?.n);
  });

  it("recycles the oldest copy and purges it with its users and files", async () => {
    const first = await personasFor(template);
    const old = (await clone(first)).buildingId;
    await ageLiveCopies();
    const second = await personasFor(template);
    const result = await clone(second, 1);
    expect(result.recycled).toBeGreaterThanOrEqual(1);

    const expired = await listExpiredDemoCopies(100);
    const listed = expired.find((c) => c.buildingId === old);
    expect(listed?.userIds.sort()).toEqual(first.personas.map((p) => p.userId).sort());
    expect(expired.some((c) => c.buildingId === result.buildingId)).toBe(false);

    const deletedFiles: string[] = [];
    // The test database lives across runs and recycled copies of earlier
    // runs are expired too; purge them all, not one batch of the oldest.
    const outcome = await purgeDemoCopies(
      {
        listExpired: listExpiredDemoCopies,
        deleteUsers: async (userIds) => {
          await ownerQuery("delete from auth_users where id = any($1::uuid[])", [userIds]);
        },
        deleteFiles: async (buildingId) => {
          deletedFiles.push(buildingId);
          return 0;
        },
        deleteCopy: deleteDemoCopy,
        log: createLogger({ requestId: "test" }),
      },
      10_000,
    );
    expect(outcome.failed).toBe(0);
    expect(deletedFiles).toContain(old);
    expect(deletedFiles).not.toContain(w.buildingA);
    expect(await ownerQuery("select 1 from buildings where id = $1", [old])).toHaveLength(0);
    expect(
      await ownerQuery("select 1 from auth_users where id = any($1::uuid[])", [
        first.personas.map((p) => p.userId),
      ]),
    ).toHaveLength(0);
    // The template and the live copy are untouched.
    expect(await ownerQuery("select 1 from buildings where id = $1", [w.buildingA])).toHaveLength(
      1,
    );
    expect(
      await ownerQuery("select 1 from buildings where id = $1", [result.buildingId]),
    ).toHaveLength(1);
  });

  it("deletes only expired copies, never the template or a live copy", async () => {
    expect(await deleteDemoCopy(w.buildingA)).toBe(false);
    const live = (await clone(await personasFor(template))).buildingId;
    expect(await deleteDemoCopy(live)).toBe(false);
  });

  it("purges nothing from a user context", async () => {
    await expect(
      asActor({ k: "user", uid: w.users.board }, (c) =>
        c.query("select app.delete_demo_copy($1::uuid)", [w.buildingA]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
