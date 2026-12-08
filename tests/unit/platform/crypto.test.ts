import { describe, expect, it } from "vitest";
import { base64url, hmacSha256Hex, timingSafeEqual, utf8 } from "@/server/platform/crypto";

describe("hmacSha256Hex", () => {
  it("matches RFC 4231 test case 2", async () => {
    await expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).resolves.toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });
});

describe("base64url", () => {
  it("uses the URL alphabet without padding", () => {
    expect(base64url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe("-__-");
    expect(base64url(utf8("ab"))).toBe("YWI");
  });
});

describe("timingSafeEqual", () => {
  it("is true only for identical strings", async () => {
    await expect(timingSafeEqual("secret", "secret")).resolves.toBe(true);
    await expect(timingSafeEqual("secret", "secreT")).resolves.toBe(false);
    await expect(timingSafeEqual("secret", "secret-longer")).resolves.toBe(false);
    await expect(timingSafeEqual("", "")).resolves.toBe(true);
  });
});
