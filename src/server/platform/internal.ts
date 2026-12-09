import "server-only";
import { z } from "zod";
import { hmacSha256Hex, timingSafeEqual } from "./crypto";

/**
 * Internal dispatch: the queue consumer and the scheduled handler run their
 * work as POSTs into the same Worker's Next.js handler (`/api/internal/*`),
 * so the data layer, Prisma and the AI client exist once, in the app
 * bundle (perf.md, M2). The edge wrapper refuses these paths from outside;
 * the token is a second, independent check (and the only one under
 * `next dev`, which has no edge wrapper).
 */
export const INTERNAL_PREFIX = "/api/internal/";
export const INTERNAL_HEADER = "x-pd-internal";

const Secret = z.object({ BETTER_AUTH_SECRET: z.string().min(32) });

/** The dispatch token, derived from a Worker secret; never sent outside the isolate. */
export async function internalToken(env: unknown): Promise<string> {
  const { BETTER_AUTH_SECRET } = Secret.parse(env);
  return hmacSha256Hex(BETTER_AUTH_SECRET, "pamet-domu:internal-dispatch:v1");
}

export async function isInternalRequest(request: Request, env: unknown): Promise<boolean> {
  const presented = request.headers.get(INTERNAL_HEADER) ?? "";
  return presented !== "" && timingSafeEqual(presented, await internalToken(env));
}

export type Dispatch = (path: string, body: unknown, requestId: string) => Promise<Response>;
