import "server-only";
import { createLogger } from "./logger";

/**
 * Workers Rate Limiting bindings (threat model TB1). A failing binding counts
 * as "limited": auth endpoints fail closed rather than open to brute force.
 */
export async function withinLimit(limiter: RateLimit, key: string): Promise<boolean> {
  try {
    const { success } = await limiter.limit({ key });
    return success;
  } catch (error) {
    createLogger().error("ratelimit.failed", { error });
    return false;
  }
}

/** The client address Cloudflare sets on every request (never X-Forwarded-For). */
export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip") ?? "unknown";
}
