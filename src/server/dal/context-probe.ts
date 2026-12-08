import "server-only";
import type { Tx } from "@/server/db/context";

export interface ContextSeen {
  /**
   * app.current_user_id(): the user id after HMAC verification. The query text
   * is identical for every user and calls only a user-defined function, which
   * Hyperdrive cannot recognise as uncacheable: with its cache on, a second
   * user could get the first user's row (ADR 0004 T12).
   */
  verifiedUserId: string | null;
  /** uid inside the raw app.ctx setting of this transaction. */
  settingUserId: string | null;
}

/**
 * Reads the context back inside the caller's transaction. The short sleep
 * keeps transactions overlapping so that a pooler leaking session state
 * between them would show up as a mismatch (M0.5 spike; ADR 0004 T4).
 */
export async function readContextSeen(tx: Tx): Promise<ContextSeen> {
  await tx.$executeRaw`select pg_sleep(0.02)`;
  const setting = await tx.$queryRaw<{ ctx: string | null }[]>`
    select current_setting('app.ctx', true) as ctx`;
  const verified = await tx.$queryRaw<{ uid: string | null }[]>`
    select app.current_user_id()::text as uid`;
  return {
    verifiedUserId: verified[0]?.uid ?? null,
    settingUserId: uidFromSignedContext(setting[0]?.ctx ?? null),
  };
}

function uidFromSignedContext(signed: string | null): string | null {
  const encoded = signed?.split(".")[0];
  if (!encoded) return null;
  const payload: unknown = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
  return typeof payload === "object" && payload !== null && "uid" in payload
    ? String(payload.uid)
    : null;
}
