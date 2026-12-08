// ADR 0004 T4 (M0.5 spike, local half): the real runInContext() + Prisma +
// @prisma/adapter-pg, with pooled connections reused across transactions.
// 200 concurrent transactions for two users must each see only their own
// context. The deployed half (Neon pooler, Hyperdrive) runs through
// `pnpm check:context-isolation`.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runInContext } from "@/server/db/context";
import { readContextSeen } from "@/server/dal/context-probe";
import { testDb } from "../support/db";

// maxUses: Infinity, so pooled connections are reused, unlike in the Worker.
const db = createDb(testDb().appUrl, { max: 5, maxUses: Number.POSITIVE_INFINITY });
afterAll(() => db.$disconnect());

const session = (requestId: string) => ({ db, contextKey: testDb().contextKey, requestId });

describe("context isolation through a connection pool", () => {
  it("200 concurrent transactions for two users never see each other's context", async () => {
    const users = [randomUUID(), randomUUID()];
    const results = await Promise.all(
      Array.from({ length: 200 }, async (_, index) => {
        const userId = users[index % 2] ?? "";
        const seen = await runInContext(
          session(`r${index}`),
          { k: "user", uid: userId },
          readContextSeen,
        );
        return { userId, seen };
      }),
    );
    const mismatches = results.filter(
      ({ userId, seen }) => seen.verifiedUserId !== userId || seen.settingUserId !== userId,
    );
    expect(mismatches).toEqual([]);
  });

  it("leaves no context behind for the next statement on a reused connection", async () => {
    const single = createDb(testDb().appUrl, { max: 1, maxUses: Number.POSITIVE_INFINITY });
    try {
      await runInContext(
        { db: single, contextKey: testDb().contextKey, requestId: "r" },
        { k: "user", uid: randomUUID() },
        async () => undefined,
      );
      const after = await single.$queryRaw<{ v: string | null }[]>`
        select current_setting('app.ctx', true) as v`;
      expect(after[0]?.v ?? "").toBe("");
    } finally {
      await single.$disconnect();
    }
  });

  it("rolls the context back with a failed transaction", async () => {
    const userId = randomUUID();
    await expect(
      runInContext(session("r"), { k: "user", uid: userId }, async (tx) => {
        await tx.$executeRaw`select 1/0`;
      }),
    ).rejects.toThrow();
    const seen = await runInContext(session("r2"), { k: "job", job: "probe" }, readContextSeen);
    expect(seen.verifiedUserId).toBeNull();
  });
});
