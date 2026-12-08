import { describe, expect, it } from "vitest";
import { signContext } from "@/server/db/context";
import { hmacSha256Hex } from "@/server/platform/crypto";

const KEY = "0123456789abcdef".repeat(4);
const decode = (part: string) =>
  JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));

describe("signContext", () => {
  it("produces base64url(payload).hex(hmac) that Postgres can verify", async () => {
    const payload = { k: "user", uid: "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11", exp: 1, rid: "r" } as const;
    const signed = await signContext(payload, KEY);
    const [encoded, signature] = signed.split(".");

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(decode(encoded ?? "")).toEqual(payload);
    expect(signature).toBe(await hmacSha256Hex(KEY, encoded ?? ""));
  });

  it("binds the signature to the key and to the payload", async () => {
    const job = { k: "job", job: "health", exp: 1, rid: "r" } as const;
    const a = await signContext(job, KEY);
    expect(await signContext(job, "f".repeat(64))).not.toBe(a);
    expect((await signContext({ ...job, job: "other" }, KEY)).split(".")[1]).not.toBe(a.split(".")[1]);
  });
});
