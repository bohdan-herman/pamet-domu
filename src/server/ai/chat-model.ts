import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { ModelCitation } from "@/server/chat/citations";
import { buildChatParams } from "@/server/chat/assemble";
import type { ChatModel, ChatRequest, ModelEvent } from "@/server/chat/model";
import { callCostMicroUsd } from "./models";

/**
 * Claude as the chat model: the beta stream (search results, citations,
 * the refusal fallback) reduced to text, citation and final events. A
 * citation arrives at the start of the text block it supports, so it is
 * held until that block ends and the marker lands after the sentence.
 * `stop_reason` is reported, never interpreted here.
 */
export function claudeChatModel(claude: Anthropic): ChatModel {
  return {
    async *stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
      const { stream: _stream, ...params } = buildChatParams(request);
      const stream = claude.beta.messages.stream(params, { signal });
      let pending: ModelCitation[] = [];
      for await (const event of stream) {
        if (event.type === "content_block_start") {
          pending = [];
        } else if (event.type === "content_block_delta") {
          const { delta } = event;
          if (delta.type === "text_delta") {
            yield { type: "text", text: delta.text };
          } else if (
            delta.type === "citations_delta" &&
            delta.citation.type === "search_result_location"
          ) {
            pending.push({
              searchResultIndex: delta.citation.search_result_index,
              source: delta.citation.source,
              startBlockIndex: delta.citation.start_block_index,
              endBlockIndex: delta.citation.end_block_index,
            });
          }
        } else if (event.type === "content_block_stop") {
          for (const citation of pending) yield { type: "citation", citation };
          pending = [];
        }
      }
      const message = await stream.finalMessage();
      const { usage, costMicroUsd } = callCostMicroUsd(message.model, message.usage);
      yield {
        type: "final",
        model: message.model,
        stopReason: message.stop_reason,
        refusalCategory:
          message.stop_reason === "refusal"
            ? (message.stop_details?.category ?? "unspecified")
            : null,
        usage,
        costMicroUsd,
      };
    },
  };
}
