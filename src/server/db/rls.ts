import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { appDatabase, getEnv } from "@/server/platform/env";
import { REQUEST_ID_HEADER } from "@/server/platform/http";
import { createRequestDb } from "./client";
import { runInContext, type ContextActor, type DbSession, type Tx } from "./context";

/**
 * Request-scoped entry points for the data access layer: every DAL function
 * runs inside withUser() or withJob() (CLAUDE.md rule 1). The Viewer grows in
 * M1 (building, role, units); RLS only ever trusts the signed user id.
 */
export interface Viewer {
  userId: string;
  /** Set when the user acts through an assistant (MCP, ADR 0010): audit rows say `mcp`. */
  mcpConnectionId?: string;
}

const userActor = (viewer: Viewer): ContextActor =>
  viewer.mcpConnectionId
    ? { k: "user", uid: viewer.userId, mcp: viewer.mcpConnectionId }
    : { k: "user", uid: viewer.userId };

const getDbSession = cache(async (): Promise<DbSession> => {
  const env = getEnv();
  const requestId = (await headers()).get(REQUEST_ID_HEADER) ?? crypto.randomUUID();
  return {
    db: createRequestDb(appDatabase(env).url),
    contextKey: env.DB_CONTEXT_HMAC_KEY,
    requestId,
  };
});

export async function withUser<T>(viewer: Viewer, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runInContext(await getDbSession(), userActor(viewer), fn);
}

export async function withJob<T>(job: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runInContext(await getDbSession(), { k: "job", job }, fn);
}
