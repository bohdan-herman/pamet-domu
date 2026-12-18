import "server-only";
import { claudeChatModel } from "@/server/ai/chat-model";
import { createClaude } from "@/server/ai/client";
import type { ChatDeps } from "@/server/chat/stream";
import { chatLimits, claudeConfig, type Env } from "@/server/platform/env";
import type { Logger } from "@/server/platform/logger";
import { fakeEmbedder, workersAiEmbedder } from "@/server/retrieval/embed";
import { stubDraftModel } from "./stub-draft";

const DRAFT_TIMEOUT_MS = 60_000;

/**
 * What a drafted reply needs: the chat's embedder, model and floor, the
 * board's limits (a draft counts against the board member's day), and the
 * template model while CLAUDE_MODE is off. The model id is AI_MODEL_DRAFT
 * (architecture § 8).
 */
export function draftDeps(env: Env, requestId: string, log: Logger): ChatDeps {
  const claude = claudeConfig(env);
  if (env.CLAUDE_MODE === "live" && !claude) log.warn("ai.claude.unconfigured");
  return {
    embed: env.AI && env.EMBEDDINGS === "workers-ai" ? workersAiEmbedder(env.AI) : fakeEmbedder,
    model: claude ? claudeChatModel(createClaude(claude, DRAFT_TIMEOUT_MS)) : stubDraftModel,
    modelName: claude ? env.AI_MODEL_DRAFT : "stub",
    limits: chatLimits(env, "board"),
    minSimilarity: env.RETRIEVAL_MIN_SIMILARITY,
    requestId,
    log,
  };
}
