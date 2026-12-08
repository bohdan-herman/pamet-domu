import pg from "pg";
import { inject } from "vitest";
import { signContext, type ContextActor } from "@/server/db/context";

export const testDb = () => inject("db");

/** Runs `fn` on one connection as the given role, closing it afterwards. */
export async function withClient<T>(
  url: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** A signed context as the Worker would send it (exp relative to now). */
export async function signedContext(
  actor: ContextActor,
  options: { key?: string; expiresIn?: number } = {},
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + (options.expiresIn ?? 60);
  return signContext({ ...actor, exp, rid: "test" }, options.key ?? testDb().contextKey);
}

/**
 * Runs `fn` in one transaction as app_user with a signed context for `actor`
 * (or none), committing on success: the way the Worker's withUser() works.
 */
export async function asActor<T>(
  actor: ContextActor | null,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  return withClient(testDb().appUrl, async (client) => {
    await client.query("begin");
    try {
      if (actor) {
        await client.query("select set_config('app.ctx', $1, true)", [await signedContext(actor)]);
      }
      const result = await fn(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}

export const asUser = <T>(userId: string, fn: (client: pg.Client) => Promise<T>) =>
  asActor({ k: "user", uid: userId }, fn);

/** Reads as the owner (bypasses RLS): for assertions only. */
export const ownerQuery = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
  withClient(testDb().ownerUrl, (c) => c.query<T>(sql, params)).then((r) => r.rows);
