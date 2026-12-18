import { describe, expect, it } from "vitest";
import {
  appDatabase,
  authDatabase,
  chatLimits,
  claudeConfig,
  demoConfig,
  EnvError,
  parseEnv,
  r2Signing,
  turnstileConfig,
} from "@/server/platform/env";

const KEY = "a".repeat(64);
const queue = { send: async () => undefined };
const limiter = { limit: async () => ({ success: true }) };
const bucket = { put: async () => null, get: async () => null, head: async () => null };
const valid = {
  DB_CONTEXT_HMAC_KEY: KEY,
  DATABASE_URL_APP: "postgresql://app_user:pw@db.example/neondb",
  DATABASE_URL_AUTH: "postgresql://auth_svc:pw@db.example/neondb",
  BETTER_AUTH_SECRET: "s".repeat(32),
  BETTER_AUTH_URL: "https://pamet-domu-preview.example.dev",
  TURNSTILE_MODE: "enforce",
  TURNSTILE_SITE_KEY: "site",
  TURNSTILE_SECRET_KEY: "secret",
  RL_AUTH: limiter,
  RL_SIGNIN: limiter,
  INGEST_QUEUE: queue,
  DOCS_BUCKET: bucket,
  R2_UPLOAD_MODE: "worker",
  R2_BUCKET: "pamet-domu-docs-local",
  R2_JURISDICTION: "eu",
  RL_UPLOAD: limiter,
  EMBEDDINGS: "fake",
  CLAUDE_MODE: "off",
  AI_TRANSCRIBE: "off",
  AI_MODEL_CLASSIFY: "claude-haiku-5-5",
  AI_MODEL_TRANSCRIBE: "claude-haiku-5-5",
  AI_MODEL_CHAT: "claude-opus-5-5",
  AI_MODEL_DRAFT: "claude-opus-5-5",
  AI_MODEL_EXTRACT: "claude-opus-5-5",
  AI_MODEL_RECHECK: "claude-opus-5-5",
  AI_GLOBAL_MONTHLY_LIMIT_USD: "20",
  AI_BUILDING_MONTHLY_LIMIT_USD: "2",
  AI_OWNER_DAILY_LIMIT_USD: "0.30",
  AI_BOARD_DAILY_LIMIT_USD: "1",
  RL_CHAT: limiter,
  RL_MCP: limiter,
  RL_DEMO: limiter,
  RL_ADMIN: limiter,
  UNRELATED_VAR: "ignored",
};

describe("parseEnv: the MCP OAuth server switch", () => {
  it("is off unless turned on", () => {
    expect(parseEnv(valid).MCP_OAUTH).toBe("off");
  });

  it("needs the resource URL when on", () => {
    expect(() => parseEnv({ ...valid, MCP_OAUTH: "on" })).toThrow(EnvError);
    const env = parseEnv({ ...valid, MCP_OAUTH: "on", MCP_RESOURCE_URL: "https://x.example/mcp" });
    expect(env.MCP_RESOURCE_URL).toBe("https://x.example/mcp");
  });
});

describe("parseEnv", () => {
  it("accepts a complete preview or local env and keeps bindings by reference", () => {
    const env = parseEnv(valid);
    expect(env.DB_CONTEXT_HMAC_KEY).toBe(KEY);
    expect(env.INGEST_QUEUE).toBe(queue);
    expect(env.RL_AUTH).toBe(limiter);
    expect(env).not.toHaveProperty("UNRELATED_VAR");
  });

  it("accepts Hyperdrive instead of URLs (production)", () => {
    const { DATABASE_URL_APP, DATABASE_URL_AUTH, ...rest } = valid;
    const env = parseEnv({
      ...rest,
      HYPERDRIVE_APP: { connectionString: "postgres://hd-app" },
      HYPERDRIVE_AUTH: { connectionString: "postgres://hd-auth" },
    });
    expect(appDatabase(env)).toEqual({ url: "postgres://hd-app", via: "hyperdrive" });
    expect(authDatabase(env)).toEqual({ url: "postgres://hd-auth", via: "hyperdrive" });
  });

  it("prefers Hyperdrive over a URL", () => {
    const env = parseEnv({ ...valid, HYPERDRIVE_APP: { connectionString: "postgres://hd" } });
    expect(appDatabase(env).via).toBe("hyperdrive");
  });

  it("uses the URLs when no Hyperdrive is bound", () => {
    const env = parseEnv(valid);
    expect(appDatabase(env)).toEqual({ url: valid.DATABASE_URL_APP, via: "direct" });
    expect(authDatabase(env)).toEqual({ url: valid.DATABASE_URL_AUTH, via: "direct" });
  });

  it("fails closed without either database connection", () => {
    const { DATABASE_URL_APP, ...noApp } = valid;
    const { DATABASE_URL_AUTH, ...noAuth } = valid;
    expect(() => parseEnv(noApp)).toThrow(/DATABASE_URL_APP/);
    expect(() => parseEnv(noAuth)).toThrow(/DATABASE_URL_AUTH/);
  });

  it("names invalid keys but never their values", () => {
    const secret = "not-a-hex-key-but-secret-material";
    try {
      parseEnv({ ...valid, DB_CONTEXT_HMAC_KEY: secret, ADMIN_JOBS_TOKEN: "short" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      expect((error as EnvError).keys.sort()).toEqual(["ADMIN_JOBS_TOKEN", "DB_CONTEXT_HMAC_KEY"]);
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it("rejects missing bindings, short auth secrets and non-Postgres URLs", () => {
    expect(() => parseEnv({ ...valid, INGEST_QUEUE: undefined })).toThrow(/INGEST_QUEUE/);
    expect(() => parseEnv({ ...valid, RL_SIGNIN: undefined })).toThrow(/RL_SIGNIN/);
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => parseEnv({ ...valid, DATABASE_URL_APP: "mysql://x" })).toThrow(/DATABASE_URL_APP/);
  });
});

describe("turnstileConfig", () => {
  it("enforces with both keys and refuses to enforce without them", () => {
    expect(turnstileConfig(parseEnv(valid))).toEqual({
      mode: "enforce",
      siteKey: "site",
      secretKey: "secret",
      hostname: "pamet-domu-preview.example.dev",
    });
    expect(
      turnstileConfig(parseEnv({ ...valid, BETTER_AUTH_URL: "http://localhost:3002" })),
    ).toMatchObject({ mode: "enforce", hostname: null });
    const { TURNSTILE_SECRET_KEY, ...noSecret } = valid;
    expect(() => parseEnv(noSecret)).toThrow(/TURNSTILE_SECRET_KEY/);
  });

  it("is off only when the mode says so explicitly", () => {
    const { TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY, ...rest } = valid;
    expect(turnstileConfig(parseEnv({ ...rest, TURNSTILE_MODE: "off" }))).toEqual({ mode: "off" });
    expect(() => parseEnv({ ...rest, TURNSTILE_MODE: undefined })).toThrow(/TURNSTILE_MODE/);
  });
});

describe("documents and AI settings (M2)", () => {
  it("needs the AI binding only for Workers AI embeddings", () => {
    expect(() => parseEnv({ ...valid, EMBEDDINGS: "workers-ai" })).toThrow(/AI/);
    expect(
      parseEnv({ ...valid, EMBEDDINGS: "workers-ai", AI: { run: async () => ({}) } }).EMBEDDINGS,
    ).toBe("workers-ai");
  });

  it("rejects a missing bucket binding or upload limiter", () => {
    expect(() => parseEnv({ ...valid, DOCS_BUCKET: undefined })).toThrow(/DOCS_BUCKET/);
    expect(() => parseEnv({ ...valid, RL_UPLOAD: undefined })).toThrow(/RL_UPLOAD/);
  });

  const signing = {
    R2_UPLOAD_MODE: "presigned",
    R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    R2_ACCESS_KEY_ID: "k".repeat(32),
    R2_SECRET_ACCESS_KEY: "s".repeat(64),
  };

  it("builds presigning credentials only when all three are set", () => {
    expect(r2Signing(parseEnv({ ...valid, ...signing }))).toEqual({
      accountId: signing.R2_ACCOUNT_ID,
      bucket: "pamet-domu-docs-local",
      jurisdiction: "eu",
      accessKeyId: signing.R2_ACCESS_KEY_ID,
      secretAccessKey: signing.R2_SECRET_ACCESS_KEY,
    });
    const { R2_SECRET_ACCESS_KEY, ...noSecret } = signing;
    expect(r2Signing(parseEnv({ ...valid, ...noSecret }))).toBeNull();
  });

  it("reads a placeholder account id as unset instead of failing the app", () => {
    const env = parseEnv({ ...valid, ...signing, R2_ACCOUNT_ID: "TODO(user)" });
    expect(env.R2_ACCOUNT_ID).toBeUndefined();
    expect(r2Signing(env)).toBeNull();
  });

  const claude = {
    CLAUDE_MODE: "live",
    ANTHROPIC_API_KEY: "sk-ant-test-0000000000000000",
    AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/gw/anthropic",
    AI_GATEWAY_TOKEN: "t".repeat(40),
  };

  it("configures Claude only when live and every secret is present", () => {
    expect(claudeConfig(parseEnv({ ...valid, ...claude }))).toEqual({
      apiKey: claude.ANTHROPIC_API_KEY,
      gatewayUrl: claude.AI_GATEWAY_URL,
      gatewayToken: claude.AI_GATEWAY_TOKEN,
    });
    expect(claudeConfig(parseEnv({ ...valid, ...claude, CLAUDE_MODE: "off" }))).toBeNull();
    const { ANTHROPIC_API_KEY, ...noKey } = claude;
    expect(claudeConfig(parseEnv({ ...valid, ...noKey }))).toBeNull();
  });

  it("refuses a gateway over plain HTTP and a model id that is not Claude's", () => {
    expect(() => parseEnv({ ...valid, ...claude, AI_GATEWAY_URL: "http://gw.example" })).toThrow(
      /AI_GATEWAY_URL/,
    );
    expect(() => parseEnv({ ...valid, AI_MODEL_CLASSIFY: "gpt-x" })).toThrow(/AI_MODEL_CLASSIFY/);
  });
});

describe("chatLimits", () => {
  it("gives owners and the board their own daily allowance, in micro-USD", () => {
    const env = parseEnv(valid);
    expect(chatLimits(env, "owner")).toEqual({
      userDayMicroUsd: 300_000,
      buildingMonthMicroUsd: 2_000_000,
      globalMonthMicroUsd: 20_000_000,
    });
    expect(chatLimits(env, "board").userDayMicroUsd).toBe(1_000_000);
  });

  it("defaults the relevance floor and rejects one outside 0..1", () => {
    expect(parseEnv(valid).RETRIEVAL_MIN_SIMILARITY).toBe(0.5);
    expect(() => parseEnv({ ...valid, RETRIEVAL_MIN_SIMILARITY: "1.5" })).toThrow(EnvError);
  });
});

describe("parseEnv: Turnstile test keys (M7)", () => {
  const TEST_SITE = "1x00000000000000000000AA";
  const TEST_SECRET = "1x0000000000000000000000000000000AA";

  it("refuses test keys on a deployed (https) origin when enforced", () => {
    expect(() => parseEnv({ ...valid, TURNSTILE_SITE_KEY: TEST_SITE })).toThrow(EnvError);
    expect(() => parseEnv({ ...valid, TURNSTILE_SECRET_KEY: TEST_SECRET })).toThrow(EnvError);
  });

  it("allows them on a local origin", () => {
    const local = {
      ...valid,
      BETTER_AUTH_URL: "http://localhost:3002",
      TURNSTILE_SITE_KEY: TEST_SITE,
      TURNSTILE_SECRET_KEY: TEST_SECRET,
    };
    expect(parseEnv(local).TURNSTILE_SITE_KEY).toBe(TEST_SITE);
  });
});

describe("demoConfig", () => {
  it("is off with a cap of 40 by default", () => {
    expect(demoConfig(parseEnv(valid))).toEqual({ enabled: false, maxActiveCopies: 40 });
  });

  it("reads the switch and the cap, and bounds the cap", () => {
    const env = parseEnv({ ...valid, DEMO_ENABLED: "true", DEMO_MAX_ACTIVE_COPIES: "10" });
    expect(demoConfig(env)).toEqual({ enabled: true, maxActiveCopies: 10 });
    expect(() => parseEnv({ ...valid, DEMO_MAX_ACTIVE_COPIES: "0" })).toThrow(EnvError);
    expect(() => parseEnv({ ...valid, DEMO_MAX_ACTIVE_COPIES: "1000" })).toThrow(EnvError);
  });
});
