import "server-only";
import { CHAT_SETTINGS } from "@/server/ai/models";
import { CHAT_PROMPT_VERSION, CHAT_SYSTEM } from "@/server/ai/prompts/chat.v1";
import type { BuildingMember } from "@/server/auth/guards";
import { finishTurn, startTurn, type FinishTurnInput } from "@/server/dal/conversations";
import type { ChatLimits } from "@/server/platform/env";
import type { Logger } from "@/server/platform/logger";
import type { Embedder } from "@/server/retrieval/embed";
import { marker, stripPrivateUse, type AskEvent } from "@/lib/ask";
import { createCitationMapper, lensOf } from "./citations";
import type { ChatModel, ModelEvent } from "./model";
import { preparePassages } from "./passages";

export interface ChatDeps {
  embed: Embedder;
  model: ChatModel;
  modelName: string;
  limits: ChatLimits;
  minSimilarity: number;
  requestId: string;
  log: Logger;
}

export interface ChatInput {
  conversationId: string | null;
  question: string;
  idempotencyKey: string;
  locale: "cs" | "en";
}

/**
 * One question, as server-sent events (architecture § 7.3, § 9.2):
 * embed → retrieve, reserve and store the question (one transaction) →
 * stream the model outside any transaction → store the answer and settle
 * the real cost (one transaction). Nothing above the relevance floor ⇒
 * "not found" without a model call. Logs ids, counts, tokens and cost —
 * never the question, the passages or the answer.
 */
export async function* runChat(
  deps: ChatDeps,
  viewer: BuildingMember,
  input: ChatInput,
  signal: AbortSignal,
): AsyncGenerator<AskEvent> {
  const log = deps.log.child({ route: "chat", buildingId: viewer.buildingId });
  let vector: number[];
  try {
    const [embedded] = await deps.embed([input.question]);
    if (!embedded) throw new Error("embedder returned nothing");
    vector = embedded;
  } catch (error) {
    log.warn("chat.embed.error", { errorName: error instanceof Error ? error.name : "unknown" });
    yield { type: "error", code: "unavailable", requestId: deps.requestId };
    return;
  }

  const turn = await startTurn(viewer, {
    conversationId: input.conversationId,
    question: input.question,
    idempotencyKey: input.idempotencyKey,
    vector,
    minSimilarity: deps.minSimilarity,
    model: deps.modelName,
    promptVersion: CHAT_PROMPT_VERSION,
    estimateMicroUsd: CHAT_SETTINGS.estimateMicroUsd,
    limits: deps.limits,
  });
  if (!turn.ok) {
    log.info("chat.refused", { code: turn.code });
    yield { type: "error", code: turn.code };
    return;
  }
  yield {
    type: "meta",
    conversationId: turn.conversationId,
    questionId: turn.questionId,
    searchedDocuments: turn.searchedDocuments,
  };
  if (turn.kind === "not_found") {
    log.info("chat.not_found", { searched: turn.searchedDocuments });
    yield { type: "sources", passages: [] };
    yield { type: "not_found" };
    yield { type: "done", answerId: turn.answerId };
    return;
  }

  const prepared = preparePassages(turn.passages);
  const mapper = createCitationMapper(prepared);
  yield { type: "sources", passages: lensOf(prepared, []) };

  const started = Date.now();
  let content = "";
  let final: Extract<ModelEvent, { type: "final" }> | null = null;
  let failure: unknown = null;
  let lastMarker = 0;
  try {
    const events = deps.model.stream(
      {
        model: deps.modelName,
        system: CHAT_SYSTEM,
        history: turn.history,
        passages: prepared,
        question: input.question,
        locale: input.locale,
      },
      signal,
    );
    for await (const event of events) {
      if (event.type === "text") {
        const text = stripPrivateUse(event.text);
        if (text === "") continue;
        content += text;
        lastMarker = 0;
        yield { type: "delta", text };
      } else if (event.type === "citation") {
        const mapped = mapper.map(event.citation);
        if (!mapped) {
          log.warn("chat.citation.unmapped");
          continue;
        }
        // One marker per source at the same spot.
        if (mapped.citation.n === lastMarker) continue;
        lastMarker = mapped.citation.n;
        content += marker(mapped.citation.n);
        yield { type: "citation", citation: mapped.citation };
      } else {
        final = event;
      }
    }
  } catch (error) {
    failure = error;
  }

  const citations = mapper.all();
  const base = {
    conversationId: turn.conversationId,
    callId: turn.callId,
    sources: lensOf(prepared, citations),
    model: final?.model ?? deps.modelName,
    promptVersion: CHAT_PROMPT_VERSION,
  };
  const latencyMs = Date.now() - started;

  let outcome: Pick<FinishTurnInput, "status" | "content" | "citations" | "settlement">;
  if (!final) {
    // The call failed or the asker stopped it: no usage is known. A failure
    // is released (it does not count against the allowance, C§22.8); a stop
    // keeps the partial answer and is charged the estimate.
    const stopped = signal.aborted; // the SDK throws its abort error then
    if (!stopped) {
      log.warn("chat.model.error", {
        errorName: failure instanceof Error ? failure.name : "unknown",
        latencyMs,
      });
    }
    outcome = {
      status: stopped ? "complete" : "failed",
      content,
      citations,
      settlement: stopped
        ? {
            released: false,
            usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
            costMicroUsd: CHAT_SETTINGS.estimateMicroUsd,
            latencyMs,
            stopReason: "aborted",
            refusalCategory: null,
          }
        : { released: true, latencyMs },
    };
  } else {
    // A refusal after any fallback: drop the partial text and its sources.
    const refused = final.stopReason === "refusal";
    outcome = {
      status: refused ? "refused" : "complete",
      content: refused ? "" : content,
      citations: refused ? [] : citations,
      settlement: {
        released: false,
        usage: final.usage,
        costMicroUsd: final.costMicroUsd,
        latencyMs,
        stopReason: final.stopReason,
        refusalCategory: final.refusalCategory,
      },
    };
    log.info("chat.answer", {
      model: final.model,
      promptVersion: CHAT_PROMPT_VERSION,
      stopReason: final.stopReason,
      refusalCategory: final.refusalCategory,
      passages: prepared.length,
      citations: citations.length,
      costMicroUsd: final.costMicroUsd,
      latencyMs,
      ...final.usage,
    });
  }

  const { answerId } = await finishTurn(viewer, { ...base, ...outcome });
  if (outcome.status === "refused") yield { type: "refused" };
  else if (outcome.status === "failed") {
    yield { type: "error", code: "unavailable", requestId: deps.requestId };
  }
  yield { type: "done", answerId };
}
