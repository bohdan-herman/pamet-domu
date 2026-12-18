import "server-only";

/**
 * Per-purpose request settings (architecture § 8, ADR 0008). Model ids come
 * from env vars; effort and max_tokens live here. Haiku 5.5 runs adaptive
 * thinking by default, so max_tokens leaves room for it.
 */
export type IngestPurpose = "classify" | "transcribe" | "extract" | "recheck";

export const PURPOSE_SETTINGS: Record<
  IngestPurpose,
  { effort: "low" | "medium"; maxTokens: number; estimateMicroUsd: number }
> = {
  // First two pages in (~2 K tokens), a few hundred out.
  classify: { effort: "low", maxTokens: 1_500, estimateMicroUsd: 5_000 },
  // Up to four scanned pages per request (~6 K in as PDF, ≤ 12 K out).
  transcribe: { effort: "low", maxTokens: 12_000, estimateMicroUsd: 60_000 },
  // Pass 1 (M4): all pages in (~8 K tokens for 6 pages), fields with quotes
  // out (~3 K typical, 8 K cap) ≈ $0.10 on Opus 5.5.
  extract: { effort: "medium", maxTokens: 8_000, estimateMicroUsd: 150_000 },
  // Pass 2, per unverified field: the cached document plus one question; a
  // verdict and a citation out. ADR 0008 planned 400 tokens; thinking cannot
  // be disabled on Opus 5.5 and counts against max_tokens, so 1,000.
  recheck: { effort: "low", maxTokens: 1_000, estimateMicroUsd: 40_000 },
};

/**
 * Answers (architecture § 8): Opus 5.5 with search results and citations,
 * streamed, no tools. Thinking cannot be disabled on Opus 5.5 and counts
 * against max_tokens, so 1,500 leaves room for it next to a ~1 K answer.
 * The estimate is a typical answer (~8 K in incl. history, ~1 K out ≈
 * $0.05); the daily allowance is shown as allowance ÷ estimate questions.
 */
export const CHAT_SETTINGS = {
  effort: "medium",
  maxTokens: 1_500,
  estimateMicroUsd: 50_000,
} as const;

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

/** Usage of one attempt of a call, as the API reports it (snake_case). */
interface ApiUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export const tokenUsage = (usage: ApiUsage): TokenUsage => ({
  inputTokens: usage.input_tokens,
  outputTokens: usage.output_tokens,
  cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
});

/**
 * Cost of a call that may have run on more than one model: with the
 * server-side refusal fallback, `usage.iterations` lists every attempt
 * (a declined attempt is billed too), each at its own model's price; the
 * top-level usage covers only the attempt that answered.
 */
export function callCostMicroUsd(
  model: string,
  usage: ApiUsage & { iterations?: ReadonlyArray<ApiUsage & { model?: string | null }> | null },
): { usage: TokenUsage; costMicroUsd: number } {
  const attempts = usage.iterations?.length ? usage.iterations : [usage];
  let cost = 0;
  const total: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  for (const attempt of attempts) {
    const tokens = tokenUsage(attempt);
    cost += costMicroUsd(("model" in attempt && attempt.model) || model, tokens);
    total.inputTokens += tokens.inputTokens;
    total.outputTokens += tokens.outputTokens;
    total.cacheReadTokens += tokens.cacheReadTokens;
    total.cacheWriteTokens += tokens.cacheWriteTokens;
  }
  return { usage: total, costMicroUsd: cost };
}

/**
 * Drafted replies (architecture § 8): the chat's request shape and settings
 * (Opus 5.5, effort medium, 1,500 tokens, search results with citations, no
 * tools) with the board's retrieval set; the estimate allows for the thread
 * in the prompt.
 */
export const DRAFT_SETTINGS = { ...CHAT_SETTINGS, estimateMicroUsd: 60_000 } as const;
