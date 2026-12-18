import { expect, test } from "@playwright/test";

// Threat model TB1 (M0.8): every response carries the baseline headers, pages
// get a fresh nonce, and Next.js puts that nonce on every script it renders.
const directives = (csp: string) =>
  new Map(
    csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .map(([name = "", ...v]) => [name, v]),
  );

test("pages send a nonce-based CSP and the baseline headers", async ({ request }) => {
  const response = await request.get("/cs");
  const headers = response.headers();
  const csp = directives(headers["content-security-policy"] ?? "");

  const nonce = csp.get("script-src")?.find((v) => v.startsWith("'nonce-"));
  expect(nonce).toMatch(/^'nonce-[A-Za-z0-9_-]{22}'$/);
  expect(csp.get("script-src")).toContain("'strict-dynamic'");
  expect(csp.get("script-src")).not.toContain("'unsafe-inline'");
  expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  expect(csp.get("object-src")).toEqual(["'none'"]);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("same-origin");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  if (new URL(response.url()).protocol === "https:") {
    expect(headers["strict-transport-security"]).toContain("max-age=63072000");
  }

  const html = await response.text();
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
  expect(scripts.length).toBeGreaterThan(0);
  const value = nonce?.slice("'nonce-".length, -1);
  for (const tag of scripts) expect(tag).toContain(`nonce="${value}"`);
});

test("every request gets its own nonce and request id", async ({ request }) => {
  const [a, b] = await Promise.all([request.get("/cs"), request.get("/cs")]);
  expect(a.headers()["content-security-policy"]).not.toBe(b.headers()["content-security-policy"]);
  expect(a.headers()["x-request-id"]).not.toBe(b.headers()["x-request-id"]);
});

test("API responses carry the same headers", async ({ request }) => {
  const headers = (await request.get("/api/health")).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
});
