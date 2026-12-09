import "server-only";
import type { TokenUsage } from "@/server/ai/models";
import type { HistoryTurn } from "@/server/dal/conversations";
import type { ModelCitation } from "./citations";
import type { PreparedPassage } from "./passages";

/**
 * What the chat needs from a model, whichever answers: Claude through the
 * SDK (`ai/chat-model.ts`) or the deterministic stand-in used while
 * CLAUDE_MODE is off (`stub-model.ts`). Keeps the orchestration testable
 * without the SDK.
 */
export interface ChatRequest {
  model: string;
  system: string;
  history: HistoryTurn[];
  passages: PreparedPassage[];
  question: string;
  locale: "cs" | "en";
}

export type ModelEvent =
  | { type: "text"; text: string }
  /** Emitted after the text it supports. */
  | { type: "citation"; citation: ModelCitation }
  | {
      type: "final";
      model: string;
      stopReason: string | null;
      refusalCategory: string | null;
      usage: TokenUsage;
      costMicroUsd: number;
    };

export interface ChatModel {
  /** Streams one answer; throws on a failed call, stops when `signal` aborts. */
  stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ModelEvent>;
}
