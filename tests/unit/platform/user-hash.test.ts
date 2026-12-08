import { describe, expect, it } from "vitest";
import { hashUserId } from "@/server/platform/user-hash";

const KEY = "b".repeat(64);
const USER = "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11";

describe("hashUserId", () => {
  it("is stable, short and does not contain the id", async () => {
    const first = await hashUserId(USER, KEY);
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    await expect(hashUserId(USER, KEY)).resolves.toBe(first);
    expect(first).not.toContain(USER.slice(0, 8));
  });

  it("differs per user and per key", async () => {
    const base = await hashUserId(USER, KEY);
    await expect(hashUserId(USER.replace("6f", "7f"), KEY)).resolves.not.toBe(base);
    await expect(hashUserId(USER, "c".repeat(64))).resolves.not.toBe(base);
  });
});
