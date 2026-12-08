import { describe, expect, it } from "vitest";
import {
  errorResponse,
  rejectCrossSiteJson,
  rejectUnlessAdmin,
  requestIdOf,
} from "@/server/platform/http";

const URL_ = "https://pamet-domu-preview.example.dev/api/thing";
const json = (headers: Record<string, string>) =>
  new Request(URL_, { method: "POST", headers, body: "{}" });

describe("errorResponse", () => {
  it("uses the one error shape and never caches", async () => {
    const response = errorResponse("not_found");
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      ok: false,
      code: "not_found",
      message: "Not found.",
    });
    expect(errorResponse("rate_limited").status).toBe(429);
    expect(errorResponse("internal").status).toBe(500);
  });
});

describe("rejectCrossSiteJson", () => {
  const origin = "https://pamet-domu-preview.example.dev";

  it("lets same-origin JSON through", () => {
    expect(rejectCrossSiteJson(json({ origin, "content-type": "application/json" }))).toBeNull();
    expect(
      rejectCrossSiteJson(json({ origin, "content-type": "application/json; charset=utf-8" })),
    ).toBeNull();
  });

  it("refuses other origins and missing Origin", () => {
    expect(
      rejectCrossSiteJson(
        json({ origin: "https://evil.example", "content-type": "application/json" }),
      )?.status,
    ).toBe(403);
    expect(rejectCrossSiteJson(json({ "content-type": "application/json" }))?.status).toBe(403);
  });

  it("refuses form encodings that a cross-site form could send", () => {
    for (const type of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data"]) {
      expect(rejectCrossSiteJson(json({ origin, "content-type": type }))?.status).toBe(415);
    }
    expect(rejectCrossSiteJson(json({ origin, "content-type": "application/jsonx" }))?.status).toBe(
      415,
    );
  });
});

describe("rejectUnlessAdmin", () => {
  const token = "f".repeat(64);
  const withAuth = (value?: string) =>
    new Request(URL_, { method: "POST", headers: value ? { authorization: value } : {} });

  it("accepts the exact bearer token", async () => {
    await expect(rejectUnlessAdmin(withAuth(`Bearer ${token}`), token)).resolves.toBeNull();
  });

  it("answers 404 for a wrong, missing or malformed token", async () => {
    for (const header of [undefined, `Bearer ${"e".repeat(64)}`, token, `Basic ${token}`]) {
      expect((await rejectUnlessAdmin(withAuth(header), token))?.status).toBe(404);
    }
  });

  it("answers 404 when the route is not configured", async () => {
    expect((await rejectUnlessAdmin(withAuth(`Bearer ${token}`), undefined))?.status).toBe(404);
  });
});

describe("requestIdOf", () => {
  it("reads the id set by the Worker, or makes one", () => {
    expect(requestIdOf(new Request(URL_, { headers: { "x-request-id": "r-1" } }))).toBe("r-1");
    expect(requestIdOf(new Request(URL_))).toMatch(/^[0-9a-f-]{36}$/);
  });
});
