import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// wrangler.jsonc is JSON with comments; TypeScript's config parser reads it.
const { config, error } = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync("wrangler.jsonc", "utf8"),
);

type Consumer = { queue: string; dead_letter_queue?: string; max_retries?: number };
type WorkerConfig = {
  name: string;
  vars: Record<string, string>;
  triggers: { crons: string[] };
  observability: { enabled: boolean; redact_query_string: boolean };
  queues: { producers: { queue: string }[]; consumers: Consumer[] };
  ratelimits: { name: string; namespace_id: string; simple: { limit: number; period: number } }[];
  hyperdrive?: unknown[];
  r2_buckets: { binding: string; bucket_name: string; jurisdiction?: string }[];
  ai?: { binding: string };
};
type Wrangler = WorkerConfig & {
  main: string;
  limits: { cpu_ms: number };
  compatibility_flags: string[];
  placement: { region: string };
  env: { preview: WorkerConfig; production: WorkerConfig };
};

const wrangler = config as Wrangler;
const envs: [string, WorkerConfig][] = [
  ["local", wrangler],
  ["preview", wrangler.env.preview],
  ["production", wrangler.env.production],
];

describe("wrangler.jsonc", () => {
  it("parses", () => expect(error).toBeUndefined());

  it("uses the custom entry, Node compatibility and Frankfurt placement (ADR 0001)", () => {
    expect(wrangler.main).toBe("worker.ts");
    expect(wrangler.compatibility_flags).toEqual(
      expect.arrayContaining(["nodejs_compat", "global_fetch_strictly_public"]),
    );
    expect(wrangler.placement.region).toBe("aws:eu-central-1");
  });

  it("caps CPU per invocation below the Paid default of 30 s (M0.9)", () => {
    expect(wrangler.limits.cpu_ms).toBeGreaterThanOrEqual(1000);
    expect(wrangler.limits.cpu_ms).toBeLessThan(30_000);
  });

  it("gives the one Cron Trigger to production only (shared account cap)", () => {
    expect(wrangler.triggers.crons).toEqual([]);
    expect(wrangler.env.preview.triggers.crons).toEqual([]);
    expect(wrangler.env.production.triggers.crons).toEqual(["*/10 * * * *"]);
  });

  it.each(envs)(
    "%s: observability on without query strings, a DLQ behind every consumer",
    (_, env) => {
      expect(env.observability.enabled).toBe(true);
      expect(env.observability.redact_query_string).toBe(true); // they may carry user input
      expect(env.queues.consumers.length).toBeGreaterThan(0);
      for (const consumer of env.queues.consumers) {
        expect(consumer.dead_letter_queue).toBe(`${consumer.queue}-dlq`);
        expect(consumer.max_retries).toBeGreaterThan(0);
      }
    },
  );

  it("keeps rate-limit namespace ids unique and inside slot 2's 2xxx range", () => {
    const ids = envs.flatMap(([, env]) => env.ratelimits.map((r) => r.namespace_id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^2\d{3}$/);
  });

  it.each(envs)("%s: no secrets among plain vars", (_, env) => {
    const secretLike = Object.keys(env.vars).filter(
      (name) =>
        (/SECRET|TOKEN|PASSWORD|DATABASE_URL/.test(name) || name.endsWith("_KEY")) &&
        name !== "TURNSTILE_SITE_KEY",
    );
    expect(secretLike).toEqual([]);
  });

  it.each(envs)(
    "%s: auth rate limits bound (RL_AUTH per IP, RL_SIGNIN per account)",
    (name, env) => {
      const limit = (binding: string) => env.ratelimits.find((r) => r.name === binding)?.simple;
      expect(limit("RL_SIGNIN")).toEqual({ limit: 3, period: 60 });
      // Locally the parallel e2e browsers share one IP; deployed it is 10 a minute.
      expect(limit("RL_AUTH")).toEqual({ limit: name === "local" ? 300 : 10, period: 60 });
    },
  );

  it("enforces Turnstile in production and locally; preview waits for the widget", () => {
    expect(wrangler.vars.TURNSTILE_MODE).toBe("enforce");
    expect(wrangler.vars.TURNSTILE_SITE_KEY).toBe("1x00000000000000000000AA"); // Cloudflare test key
    expect(wrangler.env.production.vars.TURNSTILE_MODE).toBe("enforce");
    expect(wrangler.env.production.vars.TURNSTILE_SITE_KEY).toBeUndefined(); // a secret there
    expect(wrangler.env.preview.vars.TURNSTILE_MODE).toBe("off");
  });

  it("keeps Cloudflare's Turnstile test keys out of preview and production (M7)", () => {
    const testKey = /^[123]x0{20,}[A-F]{2}$/;
    for (const env of [wrangler.env.preview, wrangler.env.production]) {
      for (const value of Object.values(env.vars)) expect(value).not.toMatch(testKey);
    }
  });

  it.each(envs)("%s: demo and admin rate limits bound, demo cap set (M7)", (name, env) => {
    const limit = (binding: string) => env.ratelimits.find((r) => r.name === binding)?.simple;
    // Locally the parallel e2e browsers share one IP; deployed: 3 demo starts a minute.
    expect(limit("RL_DEMO")).toEqual({ limit: name === "local" ? 30 : 3, period: 60 });
    expect(limit("RL_ADMIN")).toEqual({ limit: 6, period: 60 });
    expect(env.vars.DEMO_ENABLED).toBe("true");
    expect(Number(env.vars.DEMO_MAX_ACTIVE_COPIES)).toBeGreaterThan(0);
  });

  it("connects preview through the Neon pooler, not Hyperdrive (shared config cap)", () => {
    expect(wrangler.env.preview.hyperdrive).toBeUndefined();
  });

  it.each(envs)(
    "%s: documents bucket, upload limiter and embeddings are bound (M2)",
    (name, env) => {
      const bucket = env.r2_buckets.find((b) => b.binding === "DOCS_BUCKET");
      expect(bucket?.bucket_name).toBe(env.vars.R2_BUCKET);
      expect(env.ratelimits.some((r) => r.name === "RL_UPLOAD")).toBe(true);
      // Workers AI embeddings need the binding; the fake runs without it.
      expect(env.vars.EMBEDDINGS === "workers-ai").toBe(env.ai?.binding === "AI");
      if (name !== "local") {
        expect(bucket?.jurisdiction).toBe("eu"); // ADR 0007: EU jurisdiction
        expect(env.vars.R2_JURISDICTION).toBe("eu");
        expect(env.vars.R2_UPLOAD_MODE).toBe("presigned");
      }
    },
  );
});
