import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import type { QueueMessage } from "@/server/queue/messages";

/**
 * Validated Worker bindings, vars and secrets (architecture § 14). Only what
 * the current milestone uses is validated; later milestones add their keys.
 * This is the only module that reads getCloudflareContext().
 */
const hexKey = z.string().regex(/^[0-9a-f]{64}$/);
const postgresUrl = z.string().regex(/^postgres(ql)?:\/\//);

const binding = <T>(isValid: (value: object) => boolean) =>
  z.custom<T>((value) => typeof value === "object" && value !== null && isValid(value));
const hyperdrive = binding<Hyperdrive>((v) => "connectionString" in v);
const rateLimiter = binding<RateLimit>((v) => "limit" in v);
const usd = z.coerce.number().positive().max(1000);

/**
 * Cloudflare's documented Turnstile test keys (always pass, always block,
 * forced challenge): site keys `1x…AA`, `2x…AB`, `3x…FF`, secrets `1x…AA`
 * and the like. Fine locally and in CI, never on a deployed Worker.
 */
export const TURNSTILE_TEST_KEY = /^[123]x0{20,}[A-F]{2}$/;
const isTurnstileTestKey = (key: string | undefined) =>
  key !== undefined && TURNSTILE_TEST_KEY.test(key);

const EnvSchema = z
  .object({
    DB_CONTEXT_HMAC_KEY: hexKey,
    // Preview and local: direct or pooled URLs. Production: Hyperdrive.
    DATABASE_URL_APP: postgresUrl.optional(), // role app_user (domain data, RLS)
    HYPERDRIVE_APP: hyperdrive.optional(),
    DATABASE_URL_AUTH: postgresUrl.optional(), // role auth_svc (Better Auth only)
    HYPERDRIVE_AUTH: hyperdrive.optional(),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
    // "off" only until the Turnstile widget exists (preview); RL_AUTH still applies.
    TURNSTILE_MODE: z.enum(["enforce", "off"]),
    TURNSTILE_SITE_KEY: z.string().min(1).optional(),
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    // The OAuth server and /mcp (ADR 0010). "on" only where its tables exist:
    // the M1.7 spike runs it locally; preview and production get it in M6.
    MCP_OAUTH: z.enum(["on", "off"]).default("off"),
    MCP_RESOURCE_URL: z.url({ protocol: /^https?$/ }).optional(),
    RL_MCP: rateLimiter, // per member and building: /mcp calls (60/min)
    RL_AUTH: rateLimiter, // per client IP: sign-up, sign-in, invites
    RL_SIGNIN: rateLimiter, // per account: sign-ins without a Turnstile token
    // Enables the protected admin routes: diagnostics, the scheduled jobs
    // on demand (preview has no Cron Trigger) and the demo template steps.
    ADMIN_JOBS_TOKEN: hexKey.optional(),
    RL_ADMIN: rateLimiter, // one key: the admin routes together (6/min)
    // Private demo copies (M7, ADR 0011): "Try the demo" on the landing page.
    DEMO_ENABLED: z.enum(["true", "false"]).default("false"),
    DEMO_MAX_ACTIVE_COPIES: z.coerce.number().int().min(1).max(100).default(40),
    RL_DEMO: rateLimiter, // per client IP: demo starts (3/min)
    INGEST_QUEUE: binding<Queue<QueueMessage>>((v) => "send" in v),
    // Documents (ADR 0007): private bucket; uploads by presigned PUT, or
    // through the Worker where there is no S3 endpoint (Miniflare, local).
    DOCS_BUCKET: binding<R2Bucket>((v) => "put" in v && "get" in v && "head" in v),
    R2_UPLOAD_MODE: z.enum(["presigned", "worker"]),
    R2_BUCKET: z.string().regex(/^[a-z0-9-]{3,63}$/),
    R2_JURISDICTION: z.enum(["eu", "default"]),
    // Placeholders ("TODO(user)") read as unset: uploads then report
    // "unavailable" instead of taking the whole app down (r2Signing).
    R2_ACCOUNT_ID: z
      .string()
      .regex(/^[0-9a-f]{32}$/)
      .optional()
      .catch(undefined),
    R2_ACCESS_KEY_ID: z.string().min(16).optional(), // bucket-scoped token, signing only
    R2_SECRET_ACCESS_KEY: z.string().min(32).optional(),
    RL_UPLOAD: rateLimiter, // per building: createUpload
    // Embeddings (ADR 0009): Workers AI bge-m3, or the deterministic fake.
    EMBEDDINGS: z.enum(["workers-ai", "fake"]),
    AI: binding<Ai>((v) => "run" in v).optional(),
    // Claude (ADR 0008) through AI Gateway; "off" makes no model call at all.
    CLAUDE_MODE: z.enum(["live", "off"]),
    AI_TRANSCRIBE: z.enum(["on", "off"]),
    ANTHROPIC_API_KEY: z.string().min(20).optional(),
    AI_GATEWAY_URL: z.url({ protocol: /^https$/ }).optional(),
    AI_GATEWAY_TOKEN: z.string().min(20).optional(),
    AI_MODEL_CLASSIFY: z.string().regex(/^claude-[a-z0-9-]+$/),
    AI_MODEL_TRANSCRIBE: z.string().regex(/^claude-[a-z0-9-]+$/),
    AI_MODEL_CHAT: z.string().regex(/^claude-[a-z0-9-]+$/),
    AI_MODEL_DRAFT: z.string().regex(/^claude-[a-z0-9-]+$/),
    AI_MODEL_EXTRACT: z.string().regex(/^claude-[a-z0-9-]+$/),
    AI_MODEL_RECHECK: z.string().regex(/^claude-[a-z0-9-]+$/),
    // M4.8: extraction of large uploads through the Message Batches API (50 % price).
    AI_EXTRACT_BATCH: z.enum(["on", "off"]).default("off"),
    AI_GLOBAL_MONTHLY_LIMIT_USD: usd,
    AI_BUILDING_MONTHLY_LIMIT_USD: usd,
    // Each member's own daily allowance for answers (ADR 0008), by role.
    AI_OWNER_DAILY_LIMIT_USD: usd,
    AI_BOARD_DAILY_LIMIT_USD: usd,
    RL_CHAT: rateLimiter, // per user: questions (10/min)
    // Cosine similarity a passage needs to count as relevant without a
    // full-text hit (ADR 0009 relevance floor). 0.5 until the M3.9 eval
    // calibrates it against bge-m3.
    RETRIEVAL_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.5),
    CF_VERSION_METADATA: binding<WorkerVersionMetadata>((v) => "id" in v).optional(),
  })
  .refine((env) => env.DATABASE_URL_APP !== undefined || env.HYPERDRIVE_APP !== undefined, {
    message: "DATABASE_URL_APP or HYPERDRIVE_APP is required",
    path: ["DATABASE_URL_APP"],
  })
  .refine((env) => env.DATABASE_URL_AUTH !== undefined || env.HYPERDRIVE_AUTH !== undefined, {
    message: "DATABASE_URL_AUTH or HYPERDRIVE_AUTH is required",
    path: ["DATABASE_URL_AUTH"],
  })
  .refine((env) => env.MCP_OAUTH === "off" || env.MCP_RESOURCE_URL !== undefined, {
    message: "MCP_RESOURCE_URL is required when MCP_OAUTH is on",
    path: ["MCP_RESOURCE_URL"],
  })
  .refine((env) => env.EMBEDDINGS === "fake" || env.AI !== undefined, {
    message: "The AI binding is required for Workers AI embeddings",
    path: ["AI"],
  })
  .refine(
    (env) =>
      env.TURNSTILE_MODE === "off" ||
      (env.TURNSTILE_SITE_KEY !== undefined && env.TURNSTILE_SECRET_KEY !== undefined),
    { message: "Turnstile keys are required when enforced", path: ["TURNSTILE_SECRET_KEY"] },
  )
  // A deployed (https) Worker never runs on Cloudflare's always-pass test
  // keys: they would turn Turnstile into a no-op on sign-up and the demo.
  .refine(
    (env) =>
      !env.BETTER_AUTH_URL.startsWith("https://") ||
      env.TURNSTILE_MODE === "off" ||
      (!isTurnstileTestKey(env.TURNSTILE_SITE_KEY) &&
        !isTurnstileTestKey(env.TURNSTILE_SECRET_KEY)),
    { message: "Turnstile test keys on a deployed origin", path: ["TURNSTILE_SITE_KEY"] },
  );

export type Env = z.infer<typeof EnvSchema>;

/** Thrown when configuration is invalid. Lists key names only, never values. */
export class EnvError extends Error {
  constructor(readonly keys: string[]) {
    super(`Invalid environment: ${keys.join(", ")}`);
    this.name = "EnvError";
  }
}

export function parseEnv(raw: unknown): Env {
  const result = EnvSchema.safeParse(raw);
  if (result.success) return result.data;
  const keys = [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "?")))];
  throw new EnvError(keys);
}

/** Env of the current fetch request (route handlers, server components). */
export function getEnv(): Env {
  return parseEnv(getCloudflareContext().env);
}

type Connection = { url: string; via: "hyperdrive" | "direct" };

const connection = (hd: Hyperdrive | undefined, url: string | undefined): Connection =>
  hd ? { url: hd.connectionString, via: "hyperdrive" } : { url: url ?? "", via: "direct" };

/** The app_user connection: Hyperdrive when bound (production), else the URL secret. */
export function appDatabase(env: Env): Connection {
  // The schema refinement guarantees one of the two is present.
  return connection(env.HYPERDRIVE_APP, env.DATABASE_URL_APP);
}

/** The auth_svc connection, used by Better Auth only (ADR 0004 § 8). */
export function authDatabase(env: Env): Connection {
  return connection(env.HYPERDRIVE_AUTH, env.DATABASE_URL_AUTH);
}

export type TurnstileConfig =
  | { mode: "off" }
  | {
      mode: "enforce";
      siteKey: string;
      secretKey: string;
      /**
       * The hostname a token must have been solved on, and the action must
       * match exactly (security review L6). Null only on a local http
       * origin, where Cloudflare's test keys answer for example.com.
       */
      hostname: string | null;
    };

export function turnstileConfig(env: Env): TurnstileConfig {
  if (env.TURNSTILE_MODE === "off") return { mode: "off" };
  // The schema refinement guarantees both keys when enforced; an empty
  // secret would still fail closed at siteverify.
  const origin = new URL(env.BETTER_AUTH_URL);
  return {
    mode: "enforce",
    siteKey: env.TURNSTILE_SITE_KEY ?? "",
    secretKey: env.TURNSTILE_SECRET_KEY ?? "",
    hostname: origin.protocol === "https:" ? origin.hostname : null,
  };
}

export interface DemoConfig {
  enabled: boolean;
  maxActiveCopies: number;
}

export function demoConfig(env: Env): DemoConfig {
  return { enabled: env.DEMO_ENABLED === "true", maxActiveCopies: env.DEMO_MAX_ACTIVE_COPIES };
}

export interface R2Signing {
  accountId: string;
  bucket: string;
  jurisdiction: "eu" | "default";
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * The presigning credentials in presigned mode, or null when any is missing
 * (the upload action answers "unavailable"; nothing else depends on them).
 */
export function r2Signing(env: Env): R2Signing | null {
  const { R2_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId } = env;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return {
    accountId,
    bucket: env.R2_BUCKET,
    jurisdiction: env.R2_JURISDICTION,
    accessKeyId,
    secretAccessKey,
  };
}

export interface ClaudeConfig {
  apiKey: string;
  gatewayUrl: string;
  gatewayToken: string;
}

/**
 * Claude through AI Gateway, or null when CLAUDE_MODE is off or a secret is
 * missing: ingestion then classifies by rules and skips transcription.
 */
export function claudeConfig(env: Env): ClaudeConfig | null {
  const { ANTHROPIC_API_KEY: apiKey, AI_GATEWAY_URL: gatewayUrl } = env;
  const gatewayToken = env.AI_GATEWAY_TOKEN;
  if (env.CLAUDE_MODE === "off" || !apiKey || !gatewayUrl || !gatewayToken) return null;
  return { apiKey, gatewayUrl, gatewayToken };
}

export interface ChatLimits {
  userDayMicroUsd: number;
  buildingMonthMicroUsd: number;
  globalMonthMicroUsd: number;
}

/** The spend limits one member's answers count against (micro-USD). */
export function chatLimits(env: Env, role: "board" | "owner"): ChatLimits {
  const daily = role === "board" ? env.AI_BOARD_DAILY_LIMIT_USD : env.AI_OWNER_DAILY_LIMIT_USD;
  return {
    userDayMicroUsd: Math.round(daily * 1_000_000),
    buildingMonthMicroUsd: Math.round(env.AI_BUILDING_MONTHLY_LIMIT_USD * 1_000_000),
    globalMonthMicroUsd: Math.round(env.AI_GLOBAL_MONTHLY_LIMIT_USD * 1_000_000),
  };
}
