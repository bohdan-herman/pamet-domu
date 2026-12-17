import { describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/server/platform/turnstile";

const enforce = { mode: "enforce", siteKey: "site", secretKey: "secret", hostname: null } as const;
const deployed = { ...enforce, hostname: "pamet.example.org" } as const;
const check = { token: "XXXX.DUMMY.TOKEN.XXXX", action: "sign-up", remoteIp: "203.0.113.7" };
const answer = (body: unknown) => vi.fn(async () => Response.json(body));

describe("verifyTurnstile", () => {
  it("posts secret, token and client IP to siteverify and accepts success", async () => {
    const fetchImpl = answer({ success: true, hostname: "example.com", "error-codes": [] });
    expect(await verifyTurnstile(enforce, check, fetchImpl)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      secret: "secret",
      response: check.token,
      remoteip: "203.0.113.7",
    });
  });

  it("rejects a failed or foreign-action answer", async () => {
    expect(
      await verifyTurnstile(
        enforce,
        check,
        answer({ success: false, "error-codes": ["invalid-input-response"] }),
      ),
    ).toBe(false);
    expect(
      await verifyTurnstile(enforce, check, answer({ success: true, action: "sign-in" })),
    ).toBe(false);
    expect(
      await verifyTurnstile(enforce, check, answer({ success: true, action: "sign-up" })),
    ).toBe(true);
  });

  it("on a deployed origin requires our exact action and hostname (security review L6)", async () => {
    const ok = { success: true, action: "sign-up", hostname: "pamet.example.org" };
    expect(await verifyTurnstile(deployed, check, answer(ok))).toBe(true);
    expect(await verifyTurnstile(deployed, check, answer({ ...ok, action: "" }))).toBe(false);
    expect(await verifyTurnstile(deployed, check, answer({ ...ok, action: undefined }))).toBe(
      false,
    );
    expect(await verifyTurnstile(deployed, check, answer({ ...ok, action: "sign-in" }))).toBe(
      false,
    );
    expect(
      await verifyTurnstile(deployed, check, answer({ ...ok, hostname: "evil.example" })),
    ).toBe(false);
    expect(await verifyTurnstile(deployed, check, answer({ ...ok, hostname: undefined }))).toBe(
      false,
    );
  });

  it("fails closed on a missing or oversized token, bad JSON or a network error", async () => {
    const neverCalled = vi.fn();
    expect(await verifyTurnstile(enforce, { ...check, token: undefined }, neverCalled)).toBe(false);
    expect(await verifyTurnstile(enforce, { ...check, token: "x".repeat(2049) }, neverCalled)).toBe(
      false,
    );
    expect(neverCalled).not.toHaveBeenCalled();
    expect(await verifyTurnstile(enforce, check, answer({ ok: 1 }))).toBe(false);
    expect(
      await verifyTurnstile(
        enforce,
        check,
        vi.fn(async () => Promise.reject(new Error("offline"))),
      ),
    ).toBe(false);
  });

  it("passes everything when Turnstile is off (preview until the widget exists)", async () => {
    const fetchImpl = vi.fn();
    expect(await verifyTurnstile({ mode: "off" }, { ...check, token: undefined }, fetchImpl)).toBe(
      true,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
