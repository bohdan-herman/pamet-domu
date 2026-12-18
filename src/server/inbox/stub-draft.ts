import "server-only";
import type { ChatModel, ChatRequest, ModelEvent } from "@/server/chat/model";

const ZERO = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const COPY = {
  cs: {
    greeting: "Dobrý den,",
    note: "(Šablona bez AI: Claude je v tomto prostředí vypnutý. Upravte text před odesláním.)",
    lead: "k Vaší zprávě se vztahují tyto dokumenty domu:",
    closing: "S pozdravem\nvýbor SVJ",
  },
  en: {
    greeting: "Dear member,",
    note: "(A template without AI: Claude is turned off in this environment. Edit it before sending.)",
    lead: "these documents of the building concern your message:",
    closing: "Kind regards\nthe board",
  },
} as const;

/**
 * The drafting model while CLAUDE_MODE is off (local, CI, e2e): free and
 * deterministic. It writes a plain letter that says it is a template and
 * cites the top three passages the board's retrieval found, so the whole
 * flow (stream, tokens, sources, board-only warning, edit, send) can be
 * demonstrated without a key.
 */
export const stubDraftModel: ChatModel = {
  async *stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const copy = COPY[request.locale];
    yield { type: "text", text: `${copy.greeting}\n\n${copy.note}\n\n${copy.lead}\n` };
    for (const [index, prepared] of request.passages.slice(0, 3).entries()) {
      if (signal.aborted) return;
      const { passage } = prepared;
      yield {
        type: "text",
        text: `${[passage.title, passage.heading].filter(Boolean).join(", ")}.`,
      };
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
    yield { type: "text", text: `\n${copy.closing}` };
    yield {
      type: "final",
      model: "stub",
      stopReason: "end_turn",
      refusalCategory: null,
      usage: ZERO,
      costMicroUsd: 0,
    };
  },
};
