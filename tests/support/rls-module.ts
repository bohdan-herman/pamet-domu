// Stand-in for src/server/db/rls.ts in DB tests (vi.mock): the same
// runInContext() over a real app_user connection, without the request scope
// (next/headers, Cloudflare bindings) the Worker version reads.
import { createDb, type Db } from "@/server/db/client";
import { runInContext, type Tx } from "@/server/db/context";
import type { Viewer } from "@/server/db/rls";
import { testDb } from "./db";

let db: Db | undefined;

const session = () => {
  db ??= createDb(testDb().appUrl, { max: 4, maxUses: Number.POSITIVE_INFINITY });
  return { db, contextKey: testDb().contextKey, requestId: "test" };
};

export const withUser = <T>(viewer: Viewer, fn: (tx: Tx) => Promise<T>) =>
  runInContext(
    session(),
    viewer.mcpConnectionId
      ? { k: "user", uid: viewer.userId, mcp: viewer.mcpConnectionId }
      : { k: "user", uid: viewer.userId },
    fn,
  );

export const withJob = <T>(job: string, fn: (tx: Tx) => Promise<T>) =>
  runInContext(session(), { k: "job", job }, fn);

export const disconnect = () => db?.$disconnect();
