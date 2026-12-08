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
