import { afterEach, describe, expect, it, vi } from "vitest";
import { handleFetch } from "@/server/platform/edge";

const ctx = {} as ExecutionContext;

afterEach(() => vi.restoreAllMocks());

describe("handleFetch", () => {
  it("forwards a fresh request id and the CSP with its nonce to Next.js", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    let forwarded: Request | undefined;
    const response = await handleFetch(
      new Request("https://app.example/cs", { headers: { "x-request-id": "spoofed" } }),
      {},
      ctx,
      async (request) => {
        forwarded = request;
        return new Response("<html></html>", { headers: { "content-type": "text/html" } });
      },
    );

    const requestId = forwarded?.headers.get("x-request-id");
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestId).not.toBe("spoofed");
    expect(forwarded?.headers.get("content-security-policy")).toMatch(/'nonce-[A-Za-z0-9_-]{22}'/);
    expect(response.headers.get("content-security-policy")).toBe(
      forwarded?.headers.get("content-security-policy"),
    );
    expect(response.headers.get("x-request-id")).toBe(requestId);
    expect(response.headers.get("strict-transport-security")).toContain("max-age=");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    await expect(response.text()).resolves.toBe("<html></html>");
  });

  it("uses a new nonce for every request", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const next = async () => new Response("ok");
    const a = await handleFetch(new Request("https://app.example/"), {}, ctx, next);
    const b = await handleFetch(new Request("https://app.example/"), {}, ctx, next);
    expect(a.headers.get("content-security-policy")).not.toBe(
      b.headers.get("content-security-policy"),
    );
  });

  it("logs method, path without query, status and duration", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await handleFetch(
      new Request("https://app.example/cs/search?q=dluzi+jana", { method: "GET" }),
      {},
      ctx,
      async () => new Response(null, { status: 204 }),
    );
    const line = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(line).toMatchObject({ msg: "request", method: "GET", path: "/cs/search", status: 204 });
    expect(typeof line.durationMs).toBe("number");
    expect(JSON.stringify(line)).not.toContain("dluzi");
  });

  it("turns an unhandled error into a generic 500 with headers", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await handleFetch(
      new Request("http://localhost:8792/x"),
      {},
      ctx,
      async () => {
        throw new Error("db password=hunter2 at postgres://u:p@h/db");
      },
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      code: "internal",
      message: "Internal error.",
    });
    expect(response.headers.get("content-security-policy")).not.toContain("upgrade-insecure");
    expect(response.headers.get("strict-transport-security")).toBeNull();
    const logged = String(error.mock.calls[0]?.[0]);
    expect(logged).not.toContain("u:p@");
    expect(logged).not.toContain("hunter2");
  });
});
