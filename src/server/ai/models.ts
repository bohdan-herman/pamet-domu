import "server-only";

/**
 * Per-purpose request settings (architecture § 8, ADR 0008). Model ids come
 * from env vars; effort and max_tokens live here. Haiku 5.5 runs adaptive
 * thinking by default, so max_tokens leaves room for it.
 */
export type IngestPurpose = "classify" | "transcribe";

export const PURPOSE_SETTINGS: Record<
  IngestPurpose,
  { effort: "low" | "medium"; maxTokens: number; estimateMicroUsd: number }
> = {
  // First two pages in (~2 K tokens), a few hundred out.
  classify: { effort: "low", maxTokens: 1_500, estimateMicroUsd: 5_000 },
  // Up to four scanned pages per request (~6 K in as PDF, ≤ 12 K out).
  transcribe: { effort: "low", maxTokens: 12_000, estimateMicroUsd: 60_000 },
};

/**
 * List prices in micro-USD per token (= USD per million tokens), checked
 * 2026-12-09. Haiku 5.5 costs 5× more above 100 K prompt tokens; ingestion
 * prompts stay far below that. Haiku's cache-read price is not published
 * separately in our sources: 0.1× input is assumed (an over-estimate is safe).
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};
const MOST_EXPENSIVE = { input: 4, output: 20, cacheRead: 0.4 };

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * Cost of one call in micro-USD, rounded up. 5-minute cache writes cost
 * 1.25× the input price. An unknown model (a fallback
 * the table does not know yet) is priced as the most expensive one.
 */
export function costMicroUsd(model: string, usage: TokenUsage): number {
  const price = PRICES[model] ?? MOST_EXPENSIVE;
  const cost =
    usage.inputTokens * price.input +
    usage.cacheReadTokens * price.cacheRead +
    usage.cacheWriteTokens * price.input * 1.25 +
    usage.outputTokens * price.output;
  return Math.ceil(cost);
}

export const usdToMicro = (usd: number): number => Math.round(usd * 1_000_000);
