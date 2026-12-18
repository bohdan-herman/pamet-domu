// Security review L7: every account is capped at three sign-in attempts a
// minute by RL_SIGNIN whatever the Turnstile mode, so password guessing
// cannot spread over many IPs on preview, where Turnstile is off. With
// Turnstile enforced the cap asks for a challenge instead.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  mode: "off" as "off" | "enforce",
  signinAllowed: true,
  signinKeys: [] as string[],
  signedIn: 0,
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/server/auth/session", () => ({
  getAuth: () => ({
    api: {
      signInEmail: async () => {
        state.signedIn += 1;
      },
    },
  }),
}));
vi.mock("@/server/platform/env", () => ({
  getEnv: () => ({
    RL_AUTH: { limit: async () => ({ success: true }) },
    RL_SIGNIN: {
      limit: async ({ key }: { key: string }) => {
        state.signinKeys.push(key);
        return { success: state.signinAllowed };
      },
    },
  }),
  turnstileConfig: () =>
    state.mode === "off"
      ? { mode: "off" }
      : { mode: "enforce", siteKey: "s", secretKey: "k", hostname: null },
}));

const { signIn } = await import("@/features/auth/actions");

const form = () => {
  const data = new FormData();
  data.set("locale", "cs");
  data.set("email", "jana@example.cz");
  data.set("password", "nejaké heslo");
  return data;
};

beforeEach(() => {
  state.mode = "off";
  state.signinAllowed = true;
  state.signinKeys = [];
  state.signedIn = 0;
});

describe("signIn throttling (L7)", () => {
  it("counts every attempt per account even with Turnstile off", async () => {
    await expect(signIn({ status: "idle" }, form())).rejects.toMatchObject({ to: "/cs/b" });
    expect(state.signinKeys).toHaveLength(1);
    expect(state.signinKeys[0]).toMatch(/^signin:[0-9a-f]{64}$/);
    expect(state.signinKeys[0]).not.toContain("jana");
  });

  it("refuses over the limit with Turnstile off, before any password check", async () => {
    state.signinAllowed = false;
    const result = await signIn({ status: "idle" }, form());
    expect(result).toMatchObject({ status: "error", code: "rate_limited" });
    expect(state.signedIn).toBe(0);
  });

  it("asks for a challenge over the limit with Turnstile enforced", async () => {
    state.mode = "enforce";
    state.signinAllowed = false;
    const result = await signIn({ status: "idle" }, form());
    expect(result).toMatchObject({ code: "captcha_required", captcha: true });
    expect(state.signedIn).toBe(0);
  });
});
