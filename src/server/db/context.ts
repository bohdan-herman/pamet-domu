import "server-only";
import { base64url, hmacSha256Hex, utf8 } from "@/server/platform/crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "./client";

/**
 * The signed per-transaction context that RLS trusts (ADR 0004):
 * `app.ctx = base64url(json payload) + "." + hex(hmac_sha256(key, base64url part))`,
 * verified in Postgres by app.current_context(). `mcp` names the connection
 * when the user acts through an assistant (audit_log.actor_kind = mcp).
 */
export type ContextActor = { k: "user"; uid: string; mcp?: string } | { k: "job"; job: string };
export type ContextPayload = ContextActor & { exp: number; rid: string };

export const CONTEXT_TTL_SECONDS = 60;

export async function signContext(payload: ContextPayload, key: string): Promise<string> {
  const encoded = base64url(utf8(JSON.stringify(payload)));
  return `${encoded}.${await hmacSha256Hex(key, encoded)}`;
}

export type Tx = Prisma.TransactionClient;

export interface DbSession {
  db: Db;
  contextKey: string;
  requestId: string;
}

/**
 * Runs `fn` in one interactive transaction whose first statement sets the
 * signed context. `set_config(…, true)` is transaction-local, so the context
 * ends with the transaction and never reaches the next user of a pooled
 * connection (M0.5 spike, T4).
 */
export async function runInContext<T>(
  session: DbSession,
  actor: ContextActor,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const payload: ContextPayload = {
    ...actor,
    exp: Math.floor(Date.now() / 1000) + CONTEXT_TTL_SECONDS,
    rid: session.requestId,
  };
  const signed = await signContext(payload, session.contextKey);
  return session.db.$transaction(async (tx) => {
    await tx.$executeRaw`select set_config('app.ctx', ${signed}, true)`;
    return fn(tx);
  });
}
