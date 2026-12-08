import { describe, expect, it } from "vitest";
import { appDatabase, EnvError, parseEnv } from "@/server/platform/env";

const KEY = "a".repeat(64);
const queue = { send: async () => undefined };
const valid = {
  DB_CONTEXT_HMAC_KEY: KEY,
  DATABASE_URL_APP: "postgresql://app_user:pw@db.example/neondb",
  INGEST_QUEUE: queue,
  UNRELATED_VAR: "ignored",
};

describe("parseEnv", () => {
  it("accepts a complete preview or local env and keeps bindings by reference", () => {
    const env = parseEnv(valid);
    expect(env.DB_CONTEXT_HMAC_KEY).toBe(KEY);
    expect(env.INGEST_QUEUE).toBe(queue);
    expect(env).not.toHaveProperty("UNRELATED_VAR");
  });

  it("accepts Hyperdrive instead of a URL (production)", () => {
    const { DATABASE_URL_APP, ...rest } = valid;
    const env = parseEnv({ ...rest, HYPERDRIVE_APP: { connectionString: "postgres://hd" } });
    expect(appDatabase(env)).toEqual({ url: "postgres://hd", via: "hyperdrive" });
  });

  it("prefers Hyperdrive over a URL", () => {
    const env = parseEnv({ ...valid, HYPERDRIVE_APP: { connectionString: "postgres://hd" } });
    expect(appDatabase(env).via).toBe("hyperdrive");
  });

  it("uses the URL when no Hyperdrive is bound", () => {
    expect(appDatabase(parseEnv(valid))).toEqual({ url: valid.DATABASE_URL_APP, via: "direct" });
  });

  it("fails closed without any database connection", () => {
    const { DATABASE_URL_APP, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(EnvError);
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

  it("rejects a missing queue binding and non-Postgres URLs", () => {
    expect(() => parseEnv({ ...valid, INGEST_QUEUE: undefined })).toThrow(/INGEST_QUEUE/);
    expect(() => parseEnv({ ...valid, DATABASE_URL_APP: "mysql://x" })).toThrow(/DATABASE_URL_APP/);
  });
});
