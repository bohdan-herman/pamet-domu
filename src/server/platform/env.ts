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

const EnvSchema = z
  .object({
    DB_CONTEXT_HMAC_KEY: hexKey,
    // Preview and local: a direct or pooled URL as app_user. Production: Hyperdrive.
    DATABASE_URL_APP: postgresUrl.optional(),
    HYPERDRIVE_APP: binding<Hyperdrive>((v) => "connectionString" in v).optional(),
    // Enables the protected admin diagnostics routes (preview and local only).
    ADMIN_JOBS_TOKEN: hexKey.optional(),
    INGEST_QUEUE: binding<Queue<QueueMessage>>((v) => "send" in v),
    CF_VERSION_METADATA: binding<WorkerVersionMetadata>((v) => "id" in v).optional(),
  })
  .refine((env) => env.DATABASE_URL_APP !== undefined || env.HYPERDRIVE_APP !== undefined, {
    message: "DATABASE_URL_APP or HYPERDRIVE_APP is required",
    path: ["DATABASE_URL_APP"],
  });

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

/** The app_user connection: Hyperdrive when bound (production), else the URL secret. */
export function appDatabase(env: Env): { url: string; via: "hyperdrive" | "direct" } {
  if (env.HYPERDRIVE_APP) return { url: env.HYPERDRIVE_APP.connectionString, via: "hyperdrive" };
  // The schema refinement guarantees one of the two is present.
  return { url: env.DATABASE_URL_APP ?? "", via: "direct" };
}
