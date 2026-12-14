import "server-only";
import { createClaude } from "@/server/ai/client";
import { usdToMicro } from "@/server/ai/models";
import { claudeConfig, type Env } from "@/server/platform/env";
import type { Logger } from "@/server/platform/logger";
import { fakeEmbedder, workersAiEmbedder } from "@/server/retrieval/embed";
import { claudeExtractor, goldExtractor } from "./extractor";
import type { PipelineDeps } from "./pipeline";

/** Claude calls of one ingestion step stop after 50 s (the step budget is 60 s). */
const CLAUDE_TIMEOUT_MS = 50_000;

export function pipelineDeps(env: Env, log: Logger): PipelineDeps {
  const claude = claudeConfig(env);
  if (env.CLAUDE_MODE === "live" && !claude) log.warn("ai.claude.unconfigured");
  const client = claude ? createClaude(claude, CLAUDE_TIMEOUT_MS) : null;
  return {
    bucket: env.DOCS_BUCKET,
    enqueue: async (message) => {
      await env.INGEST_QUEUE.send(message);
    },
    // The schema requires the AI binding when EMBEDDINGS is workers-ai.
    embed: env.AI && env.EMBEDDINGS === "workers-ai" ? workersAiEmbedder(env.AI) : fakeEmbedder,
    claude: client,
    transcribe: env.AI_TRANSCRIBE === "on",
    models: {
      classify: env.AI_MODEL_CLASSIFY,
      transcribe: env.AI_MODEL_TRANSCRIBE,
      extract: env.AI_MODEL_EXTRACT,
    },
    // Claude off: the seed corpus's gold labels stand in, so local and e2e runs show real fields.
    extractor: client
      ? claudeExtractor(client, { extract: env.AI_MODEL_EXTRACT, recheck: env.AI_MODEL_RECHECK })
      : goldExtractor,
    extractBatch: env.AI_EXTRACT_BATCH === "on",
    limits: {
      buildingMonthMicroUsd: usdToMicro(env.AI_BUILDING_MONTHLY_LIMIT_USD),
      globalMonthMicroUsd: usdToMicro(env.AI_GLOBAL_MONTHLY_LIMIT_USD),
    },
    log,
  };
}
