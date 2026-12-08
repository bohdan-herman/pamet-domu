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
    RL_AUTH: rateLimiter, // per client IP: sign-up, sign-in, invites
    RL_SIGNIN: rateLimiter, // per account: sign-ins without a Turnstile token
    // Enables the protected admin diagnostics routes (preview and local only).
    ADMIN_JOBS_TOKEN: hexKey.optional(),
    INGEST_QUEUE: binding<Queue<QueueMessage>>((v) => "send" in v),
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
  .refine(
    (env) =>
      env.TURNSTILE_MODE === "off" ||
      (env.TURNSTILE_SITE_KEY !== undefined && env.TURNSTILE_SECRET_KEY !== undefined),
    { message: "Turnstile keys are required when enforced", path: ["TURNSTILE_SECRET_KEY"] },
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
  { mode: "off" } | { mode: "enforce"; siteKey: string; secretKey: string };

export function turnstileConfig(env: Env): TurnstileConfig {
  if (env.TURNSTILE_MODE === "off") return { mode: "off" };
  // The schema refinement guarantees both keys when enforced; an empty
  // secret would still fail closed at siteverify.
  return {
    mode: "enforce",
    siteKey: env.TURNSTILE_SITE_KEY ?? "",
    secretKey: env.TURNSTILE_SECRET_KEY ?? "",
  };
}
