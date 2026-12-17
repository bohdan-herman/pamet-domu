import "server-only";
import { z } from "zod";
import type { TurnstileConfig } from "./env";
import { createLogger } from "./logger";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_LENGTH = 2048;

const SiteverifyResponse = z.object({
  success: z.boolean(),
  action: z.string().optional(),
  hostname: z.string().optional(),
  "error-codes": z.array(z.string()).optional(),
});

export interface TurnstileCheck {
  token: string | undefined;
  /** The widget's data-action; Cloudflare's test keys return none. */
  action: string;
  remoteIp: string;
}

/**
 * Server-side Turnstile validation (siteverify). Fails closed: a missing or
 * oversized token, a network error or an unexpected answer all mean "no".
 * On a deployed origin the token must carry our action and our hostname
 * (a token solved for another form or on another site is refused); the
 * widget's hostnames are also restricted in the Cloudflare dashboard.
 */
export async function verifyTurnstile(
  config: TurnstileConfig,
  check: TurnstileCheck,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (config.mode === "off") return true;
  const { token, action, remoteIp } = check;
  if (!token || token.length > MAX_TOKEN_LENGTH) return false;

  const body = new URLSearchParams({ secret: config.secretKey, response: token });
  if (remoteIp !== "unknown") body.set("remoteip", remoteIp);
  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5_000),
    });
    const result = SiteverifyResponse.safeParse(await response.json());
    if (!result.success) return false;
    const { success, action: answered, hostname } = result.data;
    if (!success) {
      createLogger().info("turnstile.rejected", { codes: result.data["error-codes"] ?? [] });
      return false;
    }
    if (config.hostname !== null) {
      return answered === action && hostname === config.hostname;
    }
    // Local test keys answer without an action and for example.com.
    return answered === undefined || answered === "" || answered === action;
  } catch (error) {
    createLogger().warn("turnstile.unavailable", { error });
    return false;
  }
}
