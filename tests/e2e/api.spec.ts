import { expect, test } from "@playwright/test";

test("health reports the database through app_user and a signed context", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const body = await response.json();
  expect(body).toEqual({ ok: true, db: "up", version: expect.any(String) });
});

test("operator routes do not exist for callers without the token", async ({ request }) => {
  for (const path of ["/api/admin/diagnostics/context", "/api/admin/diagnostics/queue"]) {
    const response = await request.post(path, {
      data: { userId: "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11" },
      headers: { authorization: "Bearer guess" },
    });
    expect(response.status()).toBe(404);
    expect(await response.json()).toEqual({ ok: false, code: "not_found", message: "Not found." });
  }
});
