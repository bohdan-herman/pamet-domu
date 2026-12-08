import { describe, expect, it } from "vitest";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";

describe("withinLimit", () => {
  it("passes the key and the binding's verdict through", async () => {
    const keys: string[] = [];
    const limiter = {
      limit: async ({ key }: { key: string }) => (keys.push(key), { success: keys.length <= 1 }),
    };
    expect(await withinLimit(limiter, "auth:1.2.3.4")).toBe(true);
    expect(await withinLimit(limiter, "auth:1.2.3.4")).toBe(false);
    expect(keys).toEqual(["auth:1.2.3.4", "auth:1.2.3.4"]);
  });

  it("fails closed when the binding throws", async () => {
    const limiter = { limit: async () => Promise.reject(new Error("unavailable")) };
    expect(await withinLimit(limiter, "k")).toBe(false);
  });
});

describe("clientIp", () => {
  it("reads only CF-Connecting-IP", () => {
    expect(
      clientIp(new Headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" })),
    ).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "1.1.1.1" }))).toBe("unknown");
  });
});
