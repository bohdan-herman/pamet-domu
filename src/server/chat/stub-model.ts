import "server-only";
import type { ChatModel, ChatRequest, ModelEvent } from "./model";

const STUB_MODEL = "stub";
const ZERO = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const COPY = {
  cs: {
    lead: "Toto není odpověď AI: Claude je v tomto prostředí vypnutý.",
    list: "Nejbližší pasáže z dokumentů, které smíte vidět:",
  },
  en: {
    lead: "This is not an AI answer: Claude is turned off in this environment.",
    list: "The closest passages from the documents you may see:",
  },
} as const;

/**
 * The model while CLAUDE_MODE is off (local, CI, e2e, load tests): it
 * costs nothing, says plainly that it is not an answer, and cites the top
 * three retrieved passages, so the whole Ask flow (stream, markers,
 * viewer, lens) works without a key.
 */
export const stubChatModel: ChatModel = {
  async *stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const copy = COPY[request.locale];
    yield { type: "text", text: `${copy.lead}\n\n${copy.list}\n\n` };
    const top = request.passages.slice(0, 3);
    for (const [index, prepared] of top.entries()) {
      if (signal.aborted) return;
      yield { type: "text", text: `- ${prepared.title}` };
      yield {
        type: "citation",
        citation: {
          searchResultIndex: index,
          source: prepared.source,
          startBlockIndex: 0,
          endBlockIndex: 1,
        },
      };
      yield { type: "text", text: "\n" };
    }
    yield {
      type: "final",
      model: STUB_MODEL,
      stopReason: "end_turn",
      refusalCategory: null,
      usage: ZERO,
      costMicroUsd: 0,
    };
  },
};
