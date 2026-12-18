import "server-only";
import { DRAFT_SETTINGS } from "@/server/ai/models";
import {
  DRAFT_PROMPT_VERSION,
  DRAFT_SYSTEM,
  draftUserTurn,
} from "@/server/ai/prompts/draft-reply.v1";
import type { BoardViewer } from "@/server/auth/guards";
import { createCitationMapper, lensOf } from "@/server/chat/citations";
import type { ModelEvent } from "@/server/chat/model";
import { preparePassages, type PreparedPassage } from "@/server/chat/passages";
import type { ChatDeps } from "@/server/chat/stream";
import { releaseAiCall, settleAiCall } from "@/server/dal/ai-calls";
import { loadDraftSource, startDraft } from "@/server/dal/drafts";
import { injectionSignals } from "@/server/ingest/injection";
import { stripPrivateUse } from "@/lib/ask";
import type { DraftEvent } from "@/lib/inbox";

export interface DraftInput {
  requestId: string;
  idempotencyKey: string;
  locale: "cs" | "en";
  /** The board asked to search documents the author cannot open as well (B-2). */
  includeHidden: boolean;
}

/** Board-only passages are labelled for the model (the prompt says what that means). */
const labelled = (prepared: PreparedPassage[]): PreparedPassage[] =>
  prepared.map((p) =>
    p.passage.visibility === "board" ? { ...p, title: `${p.title} (board only)` } : p,
  );

/**
 * One drafted reply, as server-sent events (US-14, M5.4, threat AC4):
 * read the thread → embed the member's words → retrieve as the board and
 * reserve (one transaction) → stream the model outside any transaction →
 * settle. The member's text is data in the prompt; the model has no tools;
 * citations are accepted only into the retrieved set. The draft is never
 * stored or sent here: the board edits or confirms it and sends it with
 * the reply action. Logs ids, counts, tokens and cost — never text.
 */
export async function* runDraft(
  deps: ChatDeps,
  board: BoardViewer,
  input: DraftInput,
  signal: AbortSignal,
): AsyncGenerator<DraftEvent> {
  const log = deps.log.child({ route: "draft", buildingId: board.buildingId });
  const source = await loadDraftSource(board, input.requestId);
  if (!source) {
    yield { type: "error", code: "not_found" };
    return;
  }
  const memberText = source.messages
    .filter((m) => !m.fromBoard)
    .map((m) => m.body)
    .join("\n");
  yield {
    type: "meta",
    injectionSuspected: injectionSignals(`${source.subject}\n${memberText}`).length > 0,
  };

  let vector: number[];
  try {
    const [embedded] = await deps.embed([source.query]);
    if (!embedded) throw new Error("embedder returned nothing");
    vector = embedded;
  } catch (error) {
    log.warn("draft.embed.error", { errorName: error instanceof Error ? error.name : "unknown" });
    yield { type: "error", code: "unavailable", requestId: deps.requestId };
    return;
  }

  const started = await startDraft(board, {
    query: source.query,
    vector,
    minSimilarity: deps.minSimilarity,
    model: deps.modelName,
    promptVersion: DRAFT_PROMPT_VERSION,
    estimateMicroUsd: DRAFT_SETTINGS.estimateMicroUsd,
    idempotencyKey: input.idempotencyKey,
    limits: deps.limits,
    audience: source.audience,
    includeHidden: input.includeHidden,
  });
  if (!started.ok) {
    log.info("draft.refused", { code: started.code });
    yield { type: "error", code: started.code };
    return;
  }
  if (started.kind === "not_found") {
    log.info("draft.not_found");
    yield { type: "sources", passages: [] };
    yield { type: "not_found" };
    yield { type: "done" };
    return;
  }

  const prepared = labelled(preparePassages(started.passages));
  const mapper = createCitationMapper(prepared);
  const hidden = new Set(started.passages.filter((p) => !p.recipientVisible).map((p) => p.chunkId));
  yield {
    type: "sources",
    passages: lensOf(prepared, []).map((p) => ({
      ...p,
      recipientVisible: !hidden.has(p.chunkId),
    })),
  };

  const begun = Date.now();
  let final: Extract<ModelEvent, { type: "final" }> | null = null;
  let failure: unknown = null;
  let lastMarker = 0;
  try {
    const events = deps.model.stream(
      {
        model: deps.modelName,
        system: DRAFT_SYSTEM,
        history: [],
        passages: prepared,
        question: draftUserTurn(source),
        locale: input.locale,
      },
      signal,
    );
    for await (const event of events) {
      if (event.type === "text") {
        const text = stripPrivateUse(event.text);
        if (text === "") continue;
        lastMarker = 0;
        yield { type: "delta", text };
      } else if (event.type === "citation") {
        const mapped = mapper.map(event.citation);
        if (!mapped) {
          log.warn("draft.citation.unmapped");
          continue;
        }
        if (mapped.citation.n === lastMarker) continue;
        lastMarker = mapped.citation.n;
        yield { type: "citation", citation: mapped.citation };
      } else {
        final = event;
      }
    }
  } catch (error) {
    failure = error;
  }
  const latencyMs = Date.now() - begun;

  if (!final) {
    if (signal.aborted) {
      // [Zastavit] or a closed connection: the model was called and its
      // tokens are billed, so the estimate is charged, as in the chat
      // (security re-check N1). A stop is never free.
      await settleAiCall(board, started.callId, {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costMicroUsd: DRAFT_SETTINGS.estimateMicroUsd,
        latencyMs,
        stopReason: "aborted",
        refusalCategory: null,
      });
      log.info("draft.stopped", { latencyMs });
      yield { type: "done" };
      return;
    }
    // The call failed: nothing is known about usage, so the reservation is
    // released (C§24: "Můžete odpovědět sami").
    log.warn("draft.model.error", {
      errorName: failure instanceof Error ? failure.name : "unknown",
      latencyMs,
    });
    await releaseAiCall(board, started.callId);
    yield { type: "error", code: "unavailable", requestId: deps.requestId };
    yield { type: "done" };
    return;
  }

  await settleAiCall(board, started.callId, {
    ...final.usage,
    costMicroUsd: final.costMicroUsd,
    latencyMs,
    stopReason: final.stopReason,
    refusalCategory: final.refusalCategory,
  });
  log.info("draft.done", {
    model: final.model,
    promptVersion: DRAFT_PROMPT_VERSION,
    stopReason: final.stopReason,
    refusalCategory: final.refusalCategory,
    passages: prepared.length,
    citations: mapper.all().length,
    costMicroUsd: final.costMicroUsd,
    latencyMs,
    ...final.usage,
  });
  // A refusal after any fallback: the client drops what streamed.
  if (final.stopReason === "refusal") yield { type: "refused" };
  yield { type: "done" };
}
