import "server-only";
import type { BoardViewer } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import type { ChatLimits } from "@/server/platform/env";
import { reservationKey } from "./ai-calls";
import { audienceSees, searchInTx, type Audience, type RetrievedPassage } from "./retrieval";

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
  /** What the request's author may open now (live membership and units). */
  audience: Audience;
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
        authorId: true,
        messages: {
          orderBy: { createdAt: "desc" },
          take: DRAFT_MESSAGES,
          select: { isBoardReply: true, authorName: true, body: true },
        },
      },
    }),
  );
  if (!request) return null;
  const audience = await recipientAudience(board, request.authorId);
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
    audience,
  };
}

/**
 * The author's live view of the building's documents: everything when on
 * the board; else published owners' documents and their own units'
 * letters. A former member (or a deleted account) sees owners' documents
 * only, which is what the reply's chips would still open for nobody else.
 */
async function recipientAudience(board: BoardViewer, authorId: string | null): Promise<Audience> {
  if (!authorId) return { all: false, unitIds: [] };
  const membership = await withUser(board, (tx) =>
    tx.membership.findFirst({
      where: { buildingId: board.buildingId, userId: authorId, status: "active" },
      select: { role: true, units: { select: { unitId: true } } },
    }),
  );
  if (membership?.role === "board") return { all: true };
  return { all: false, unitIds: membership?.units.map((u) => u.unitId) ?? [] };
}

/** A retrieved passage with whether the reply's recipient may open it. */
export type DraftPassage = RetrievedPassage & { recipientVisible: boolean };

export type StartDraftResult =
  | { ok: false; code: "over_budget" | "building_over_budget" | "conflict" }
  | { ok: true; kind: "not_found" }
  | { ok: true; kind: "draft"; callId: string; passages: DraftPassage[] };

/**
 * Retrieval as the board and the budget reservation, in one transaction.
 * By default only passages the request's author may open are candidates
 * (B-2): a reply never quotes a neighbour's letter or a board-only minute
 * by accident. With `includeHidden` the board asked explicitly to search
 * its own documents too (board only, unpublished) — never another unit's
 * letters (N-5); each passage then says whether the author can open it and
 * the composer warns before such a reply is sent. Nothing above the
 * relevance floor ⇒ no model call, no charge.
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
    audience: Audience;
    includeHidden: boolean;
  },
): Promise<StartDraftResult> {
  try {
    return await startDraftInTx(board, input);
  } catch (error) {
    // A reused key (security review C1): never a model call on an existing
    // reservation, whoever made it and whatever its state.
    const info = dbErrorInfo(error);
    if (info.hint === "conflict" || info.sqlState === SQLSTATE.uniqueViolation) {
      return { ok: false, code: "conflict" };
    }
    throw error;
  }
}

function startDraftInTx(
  board: BoardViewer,
  input: Parameters<typeof startDraft>[1],
): Promise<StartDraftResult> {
  return withUser(board, async (tx) => {
    const found = await searchInTx(tx, board, {
      question: input.query,
      vector: input.vector,
      minSimilarity: input.minSimilarity,
      audience:
        input.includeHidden && !input.audience.all
          ? { ...input.audience, boardDocuments: true }
          : input.audience,
    });
    if (found.length === 0) return { ok: true, kind: "not_found" };
    const passages = found.map((p) => ({
      ...p,
      recipientVisible: audienceSees(input.audience, p),
    }));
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
      ${input.estimateMicroUsd}::bigint, ${reservationKey("draft", board.userId, input.idempotencyKey)},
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
