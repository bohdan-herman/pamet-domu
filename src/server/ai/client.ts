import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { ClaudeConfig } from "@/server/platform/env";

/**
 * The Anthropic SDK through Cloudflare AI Gateway (ADR 0008): the gateway
 * is authenticated (`cf-aig-authorization`) and keeps metadata but not
 * payloads (`cf-aig-collect-log-payload: false`), so no document text or
 * question is stored there. Two SDK retries for 429/5xx/connection errors.
 */
export function createClaude(config: ClaudeConfig, timeoutMs: number): Anthropic {
  return new Anthropic({
    apiKey: config.apiKey,
    baseURL: config.gatewayUrl,
    maxRetries: 2,
    timeout: timeoutMs,
    defaultHeaders: {
      "cf-aig-authorization": `Bearer ${config.gatewayToken}`,
      "cf-aig-collect-log-payload": "false",
    },
  });
}

/** Server-side refusal fallback (ADR 0008); a model without fallbacks runs alone. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** Transient: worth another attempt of the ingestion step later. */
export function isTransientClaudeError(error: unknown): boolean {
  return (
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.InternalServerError ||
    error instanceof Anthropic.APIConnectionError
  );
}
