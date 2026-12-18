import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { CHAT_SETTINGS } from "@/server/ai/models";
import { FALLBACK_BETA } from "@/server/ai/client";
import type { ChatRequest } from "./model";

type Params = Anthropic.Beta.Messages.MessageCreateParamsStreaming;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type SearchResult = Anthropic.Beta.Messages.BetaSearchResultBlockParam;

const EPHEMERAL = { type: "ephemeral" } as const;

/**
 * The request of one answer (ADR 0008/0009). Order is cache-friendly:
 * system prompt, then the earlier turns as plain text (both cached), then
 * the new turn with this question's passages as search results, citations
 * on, and the question last. Passages never go in the system prompt, and
 * only the asker's retrieved passages are sent: the model has nothing else
 * to leak. Pure.
 */
export function buildChatParams(request: ChatRequest): Params {
  const history: MessageParam[] = request.history.flatMap((turn): MessageParam[] => [
    { role: "user", content: turn.question },
    { role: "assistant", content: turn.answer },
  ]);
  const last = history.at(-1);
  if (last && typeof last.content === "string") {
    last.content = [{ type: "text", text: last.content, cache_control: EPHEMERAL }];
  }

  const results: SearchResult[] = request.passages.map((prepared) => ({
    type: "search_result",
    source: prepared.source,
    title: prepared.title,
    content: prepared.blocks.map((block) => ({ type: "text", text: block.text })),
    citations: { enabled: true },
  }));

  return {
    model: request.model,
    max_tokens: CHAT_SETTINGS.maxTokens,
    stream: true,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort: CHAT_SETTINGS.effort },
    system: [{ type: "text", text: request.system, cache_control: EPHEMERAL }],
    messages: [
      ...history,
      { role: "user", content: [...results, { type: "text", text: request.question }] },
    ],
  };
}
