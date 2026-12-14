import "server-only";
import type { BoardViewer } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import type { ChatLimits } from "@/server/platform/env";
import { searchInTx, type RetrievedPassage } from "./retrieval";

/**
 * The data side of a drafted reply (US-14, M5.4). Two short transactions
 * frame the model call, as in the chat: `loadDraftSource` reads the thread
 * under the board's RLS, `startDraft` retrieves as the board and reserves
 * the board member's budget; the model runs outside any transaction, and
 * the call is settled with `settleAiCall` / `releaseAiCall` afterwards.
 * Nothing of the draft is stored: only a reply the board sends is.
 */

/** The messages the model sees: the newest six, each as written. */
const DRAFT_MESSAGES = 6;

export interface DraftSource {
  subject: string;
  messages: { fromBoard: boolean; authorName: string; body: string }[];
  /** What retrieval searches for: the subject and the owner's own words. */
  query: string;
}

export async function loadDraftSource(
  board: BoardViewer,
  requestId: string,
): Promise<DraftSource | null> {
  const request = await withUser(board, (tx) =>
    tx.request.findFirst({
      where: { id: requestId, buildingId: board.buildingId },
      select: {
        subject: true,
        messages: {
          orderBy: { createdAt: "desc" },
          take: DRAFT_MESSAGES,
          select: { isBoardReply: true, authorName: true, body: true },
        },
      },
    }),
  );
  if (!request) return null;
  const messages = request.messages.reverse().map((m) => ({
    fromBoard: m.isBoardReply,
    authorName: m.authorName,
    body: m.body,
  }));
  const ownerWords = messages.filter((m) => !m.fromBoard).map((m) => m.body);
  return {
    subject: request.subject,
    messages,
    query: [request.subject, ...ownerWords].join("\n").slice(0, 2_000),
  };
}

export type StartDraftResult =
  | { ok: false; code: "over_budget" | "building_over_budget" }
  | { ok: true; kind: "not_found" }
  | { ok: true; kind: "draft"; callId: string; passages: RetrievedPassage[] };

/**
 * Retrieval as the board (it may cite board-only passages; the composer
 * warns before such a reply is sent) and the budget reservation, in one
 * transaction. Nothing above the relevance floor ⇒ no model call, no charge.
 */
export async function startDraft(
  board: BoardViewer,
  input: {
    query: string;
    vector: number[];
    minSimilarity: number;
    model: string;
    promptVersion: string;
    estimateMicroUsd: number;
    idempotencyKey: string;
    limits: ChatLimits;
  },
): Promise<StartDraftResult> {
  return withUser(board, async (tx) => {
    const passages = await searchInTx(tx, board, {
      question: input.query,
      vector: input.vector,
      minSimilarity: input.minSimilarity,
    });
    if (passages.length === 0) return { ok: true, kind: "not_found" };
    const callId = await tryReserve(tx, board, input);
    if (!callId) return { ok: false, code: await overBudgetScope(tx, board, input) };
    return { ok: true, kind: "draft", callId, passages };
  });
}

async function tryReserve(
  tx: Tx,
  board: BoardViewer,
  input: Parameters<typeof startDraft>[1],
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string | null }[]>`
    select app.try_reserve_ai_budget(${board.buildingId}::uuid,
      'draft_reply'::public.ai_purpose, ${input.model}, ${input.promptVersion},
      ${input.estimateMicroUsd}::bigint, ${`draft:${input.idempotencyKey}`},
      ${input.limits.userDayMicroUsd}::bigint, ${input.limits.buildingMonthMicroUsd}::bigint,
      ${input.limits.globalMonthMicroUsd}::bigint)::text as id`;
  return rows[0]?.id ?? null;
}

async function overBudgetScope(
  tx: Tx,
  board: BoardViewer,
  input: Parameters<typeof startDraft>[1],
): Promise<"over_budget" | "building_over_budget"> {
  const rows = await tx.$queryRaw<{ full: boolean }[]>`
    select spent_micro_usd + reserved_micro_usd + ${input.estimateMicroUsd}::bigint
           > limit_micro_usd as full
      from public.budget_counters
     where scope = 'user_day' and user_id = ${board.userId}::uuid
       and period_start = (now() at time zone 'Europe/Prague')::date`;
  return rows[0]?.full ? "over_budget" : "building_over_budget";
}
