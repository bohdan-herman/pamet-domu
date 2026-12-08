// app.current_context() and friends (ADR 0004): the signed context is the only
// identity RLS trusts. Run as app_user, the role the Worker uses.
import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { describe, expect, it } from "vitest";
import { setContextKey } from "../../scripts/lib/db-admin.ts";
import { signedContext, testDb, withClient } from "../support/db";

const USER = randomUUID();

/** Sets app.ctx in a transaction and evaluates `expression` in it. */
async function evaluate(client: pg.Client, ctx: string | null, expression: string) {
  await client.query("begin");
  try {
    if (ctx !== null) await client.query("select set_config('app.ctx', $1, true)", [ctx]);
    const { rows } = await client.query(`select ${expression} as value`);
    return rows[0]?.value;
  } finally {
    await client.query("rollback");
  }
}

const asApp = <T>(fn: (client: pg.Client) => Promise<T>) => withClient(testDb().appUrl, fn);

describe("signed context", () => {
  it("returns the verified user id for a user context", async () => {
    const ctx = await signedContext({ k: "user", uid: USER });
    await asApp(async (c) => {
      expect(await evaluate(c, ctx, "app.current_user_id()")).toBe(USER);
      expect(await evaluate(c, ctx, "app.current_actor_kind()")).toBe("user");
    });
  });

  it("knows jobs and gives them no user id", async () => {
    const ctx = await signedContext({ k: "job", job: "health" });
    await asApp(async (c) => {
      expect(await evaluate(c, ctx, "app.current_actor_kind()")).toBe("job");
      expect(await evaluate(c, ctx, "app.current_user_id()")).toBeNull();
      expect(await evaluate(c, ctx, "app.current_context()->>'job'")).toBe("health");
    });
  });

  it("is anonymous without a context", async () => {
    await asApp(async (c) => {
      expect(await evaluate(c, null, "app.current_user_id()")).toBeNull();
      expect(await evaluate(c, "", "app.current_context()")).toBeNull();
    });
  });

  it.each([
    ["a forged signature", async () => (await signedContext({ k: "user", uid: USER })).replace(/.$/, (c) => (c === "0" ? "1" : "0")), /signature invalid/],
    ["another key", () => signedContext({ k: "user", uid: USER }, { key: "e".repeat(64) }), /signature invalid/],
    ["an expired context", () => signedContext({ k: "user", uid: USER }, { expiresIn: -1 }), /expired/],
    ["garbage", async () => "not-a-context", /malformed/],
    ["a short signature", async () => "eyJrIjoidXNlciJ9.abc", /malformed/],
  ])("rejects %s loudly (SQLSTATE 28000)", async (_, make, message) => {
    const ctx = await make();
    await asApp(async (c) => {
      await expect(evaluate(c, ctx, "app.current_user_id()")).rejects.toMatchObject({
        code: "28000",
        message: expect.stringMatching(message),
      });
    });
  });

  it("rejects a payload swapped under a valid signature", async () => {
    const mine = await signedContext({ k: "user", uid: USER });
    const theirs = await signedContext({ k: "user", uid: randomUUID() });
    const spliced = `${theirs.split(".")[0]}.${mine.split(".")[1]}`;
    await asApp(async (c) => {
      await expect(evaluate(c, spliced, "app.current_user_id()")).rejects.toThrow(/signature invalid/);
    });
  });

  it("treats a signed payload without exp as expired", async () => {
    const { signContext } = await import("@/server/db/context");
    const ctx = await signContext({ k: "user", uid: USER, rid: "r" } as never, testDb().contextKey);
    await asApp(async (c) => {
      await expect(evaluate(c, ctx, "app.current_user_id()")).rejects.toThrow(/expired/);
    });
  });

  it("is transaction-local: nothing is left on the connection afterwards", async () => {
    const ctx = await signedContext({ k: "user", uid: USER });
    await asApp(async (c) => {
      expect(await evaluate(c, ctx, "app.current_user_id()")).toBe(USER);
      const { rows } = await c.query("select current_setting('app.ctx', true) as v");
      expect(rows[0]?.v ?? "").toBe("");
      expect(await evaluate(c, null, "app.current_user_id()")).toBeNull();
    });
  });

  it("accepts the previous key during a rotation, then only the new one", async () => {
    const { ownerUrl, contextKey } = testDb();
    const oldCtx = await signedContext({ k: "user", uid: USER });
    const newKey = randomBytes(32).toString("hex");
    try {
      await withClient(ownerUrl, (c) => setContextKey(c, newKey));
      const newCtx = await signedContext({ k: "user", uid: USER }, { key: newKey });
      await asApp(async (c) => {
        expect(await evaluate(c, oldCtx, "app.current_user_id()")).toBe(USER);
        expect(await evaluate(c, newCtx, "app.current_user_id()")).toBe(USER);
      });
      // A second rotation drops the oldest key.
      await withClient(ownerUrl, (c) => setContextKey(c, randomBytes(32).toString("hex")));
      await asApp(async (c) => {
        await expect(evaluate(c, oldCtx, "app.current_user_id()")).rejects.toThrow(/signature invalid/);
      });
    } finally {
      await withClient(ownerUrl, (c) => setContextKey(c, contextKey));
    }
  });

  it("fails loudly when no key is configured", async () => {
    const { ownerUrl, contextKey } = testDb();
    const ctx = await signedContext({ k: "user", uid: USER });
    try {
      await withClient(ownerUrl, (c) => c.query("delete from app_private.settings"));
      await asApp(async (c) => {
        await expect(evaluate(c, ctx, "app.current_user_id()")).rejects.toThrow(/not configured/);
      });
    } finally {
      await withClient(ownerUrl, (c) => setContextKey(c, contextKey));
    }
  });
});
