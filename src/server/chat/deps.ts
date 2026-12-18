import "server-only";
import { claudeChatModel } from "@/server/ai/chat-model";
import { createClaude } from "@/server/ai/client";
import { chatLimits, claudeConfig, type Env } from "@/server/platform/env";
import type { Logger } from "@/server/platform/logger";
import { fakeEmbedder, workersAiEmbedder } from "@/server/retrieval/embed";
import type { ChatDeps } from "./stream";
import { stubChatModel } from "./stub-model";

/** The first token is due within 3.5 s; a whole answer gets 60 s. */
const CHAT_TIMEOUT_MS = 60_000;

export function chatDeps(
  env: Env,
  role: "board" | "owner",
  requestId: string,
  log: Logger,
): ChatDeps {
  const claude = claudeConfig(env);
  if (env.CLAUDE_MODE === "live" && !claude) log.warn("ai.claude.unconfigured");
  return {
    embed: env.AI && env.EMBEDDINGS === "workers-ai" ? workersAiEmbedder(env.AI) : fakeEmbedder,
    model: claude ? claudeChatModel(createClaude(claude, CHAT_TIMEOUT_MS)) : stubChatModel,
    modelName: claude ? env.AI_MODEL_CHAT : "stub",
    limits: chatLimits(env, role),
    minSimilarity: env.RETRIEVAL_MIN_SIMILARITY,
    requestId,
    log,
  };
}
