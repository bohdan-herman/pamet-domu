import { describe, expect, it } from "vitest";
import { INTERNAL_HEADER, internalToken, isInternalRequest } from "@/server/platform/internal";

const env = { BETTER_AUTH_SECRET: "s".repeat(32) };
const request = (token?: string) =>
  new Request("https://internal.invalid/api/internal/ingest", {
    method: "POST",
    headers: token === undefined ? {} : { [INTERNAL_HEADER]: token },
  });

describe("internal dispatch token", () => {
  it("is derived from the auth secret and stable", async () => {
    const token = await internalToken(env);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await internalToken(env)).toBe(token);
    expect(await internalToken({ BETTER_AUTH_SECRET: "t".repeat(32) })).not.toBe(token);
  });

  it("admits only a request that carries the token", async () => {
    expect(await isInternalRequest(request(await internalToken(env)), env)).toBe(true);
    expect(await isInternalRequest(request(), env)).toBe(false);
    expect(await isInternalRequest(request(""), env)).toBe(false);
    expect(await isInternalRequest(request("0".repeat(64)), env)).toBe(false);
  });

  it("fails closed without a usable secret", async () => {
    await expect(internalToken({})).rejects.toThrow();
  });
});
