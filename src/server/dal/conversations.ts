import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { BuildingMember } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import { withUser } from "@/server/db/rls";
import { reservationKey } from "./ai-calls";
import { decodeCursor, encodeCursor } from "./documents";
import type { TokenUsage } from "@/server/ai/models";
import {
  conversationTitle,
  plainAnswer,
  TURN_CAP,
  type Citation,
  type LensPassage,
} from "@/lib/ask";
import { VISIBILITIES } from "@/lib/documents";
import { countSearchableDocuments, searchInTx, type RetrievedPassage } from "./retrieval";

/**
 * Conversations and their messages (US-10–12, architecture § 7.3). Two
 * short transactions frame every answer: `startTurn` checks the
 * conversation, retrieves under RLS, reserves the budget and stores the
 * question; `finishTurn` stores the answer and settles the real cost. The
 * model streams between them, outside any transaction.
 */

/** Earlier turns the model sees: the last six complete, unrevoked ones. */
const HISTORY_TURNS = 6;

export interface HistoryTurn {
  question: string;
  answer: string;
}

export interface TurnInput {
  conversationId: string | null;
  question: string;
  idempotencyKey: string;
  vector: number[];
  minSimilarity: number;
  model: string;
  promptVersion: string;
  estimateMicroUsd: number;
  limits: { userDayMicroUsd: number; buildingMonthMicroUsd: number; globalMonthMicroUsd: number };
}

export type StartTurnResult =
  | {
      ok: false;
      code: "not_found" | "conversation_full" | "conflict" | "over_budget" | "building_over_budget";
    }
  | {
      ok: true;
      kind: "not_found";
      conversationId: string;
      questionId: string;
      answerId: string;
      searchedDocuments: number;
    }
  | {
      ok: true;
      kind: "answer";
      conversationId: string;
      questionId: string;
      callId: string;
      history: HistoryTurn[];
      passages: RetrievedPassage[];
      searchedDocuments: number;
    };

type Refusal = Extract<StartTurnResult, { ok: false }>;
class TurnRefused extends Error {
  constructor(readonly code: Refusal["code"]) {
    super(code);
  }
}

export async function startTurn(
  viewer: BuildingMember,
  input: TurnInput,
): Promise<StartTurnResult> {
  try {
    return await withUser(viewer, (tx) => startTurnInTx(tx, viewer, input));
  } catch (error) {
    if (error instanceof TurnRefused) return { ok: false, code: error.code };
    // The same question key raced in from a second tab or a retry, or the
    // reservation key was used before (security review C1/H1): never a
    // second model call on an existing reservation.
    const info = dbErrorInfo(error);
    if (info.sqlState === SQLSTATE.uniqueViolation || info.hint === "conflict") {
      return { ok: false, code: "conflict" };
    }
    throw error;
  }
}

async function startTurnInTx(
  tx: Tx,
  viewer: BuildingMember,
  input: TurnInput,
): Promise<StartTurnResult> {
  const repeated = await tx.message.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true },
  });
  if (repeated) throw new TurnRefused("conflict");

  const conversation = input.conversationId
    ? await tx.conversation.findFirst({
        where: { id: input.conversationId, buildingId: viewer.buildingId },
        select: { id: true, turnCount: true },
      })
    : null;
  if (input.conversationId && !conversation) throw new TurnRefused("not_found");
  if (conversation && conversation.turnCount >= TURN_CAP) {
    throw new TurnRefused("conversation_full");
  }

  // One connection serves the transaction, so these run one after another.
  const passages = await searchInTx(tx, viewer, {
    question: input.question,
    vector: input.vector,
    minSimilarity: input.minSimilarity,
  });
  const searchedDocuments = await countSearchableDocuments(tx, viewer);
  const history = conversation ? await loadHistory(tx, conversation.id) : [];

  let callId: string | null = null;
  if (passages.length > 0) {
    callId = await tryReserve(tx, viewer, input);
    if (!callId) throw new TurnRefused(await overBudgetScope(tx, viewer, input));
  }

  const conversationId =
    conversation?.id ??
    (
      await tx.conversation.create({
        data: {
          buildingId: viewer.buildingId,
          userId: viewer.userId,
          title: conversationTitle(input.question),
        },
        select: { id: true },
      })
    ).id;
  const question = await tx.message.create({
    data: {
      conversationId,
      buildingId: viewer.buildingId,
      userId: viewer.userId,
      role: "user",
      content: input.question,
      idempotencyKey: input.idempotencyKey,
    },
    select: { id: true },
  });

  if (!callId) {
    // Nothing above the relevance floor: answer "not found" without a model
    // call, so it costs nothing and cannot be steered by the question.
    const answer = await tx.message.create({
      data: {
        conversationId,
        buildingId: viewer.buildingId,
        userId: viewer.userId,
        role: "assistant",
        status: "not_found",
        content: "",
        promptVersion: input.promptVersion,
      },
      select: { id: true },
    });
    await bumpConversation(tx, conversationId);
    return {
      ok: true,
      kind: "not_found",
      conversationId,
      questionId: question.id,
      answerId: answer.id,
      searchedDocuments,
    };
  }
  return {
    ok: true,
    kind: "answer",
    conversationId,
    questionId: question.id,
    callId,
    history,
    passages,
    searchedDocuments,
  };
}

async function tryReserve(tx: Tx, viewer: BuildingMember, input: TurnInput) {
  const rows = await tx.$queryRaw<{ id: string | null }[]>`
    select app.try_reserve_ai_budget(${viewer.buildingId}::uuid, 'chat'::public.ai_purpose,
      ${input.model}, ${input.promptVersion}, ${input.estimateMicroUsd}::bigint,
      ${reservationKey("chat", viewer.userId, input.idempotencyKey)},
      ${input.limits.userDayMicroUsd}::bigint,
      ${input.limits.buildingMonthMicroUsd}::bigint,
      ${input.limits.globalMonthMicroUsd}::bigint)::text as id`;
  return rows[0]?.id ?? null;
}

/** Which limit refused: the asker's own day, or the building's (or global) month. */
async function overBudgetScope(
  tx: Tx,
  viewer: BuildingMember,
  input: TurnInput,
): Promise<"over_budget" | "building_over_budget"> {
  const rows = await tx.$queryRaw<{ full: boolean }[]>`
    select spent_micro_usd + reserved_micro_usd + ${input.estimateMicroUsd}::bigint
           > limit_micro_usd as full
      from public.budget_counters
     where scope = 'user_day' and user_id = ${viewer.userId}::uuid
       and period_start = (now() at time zone 'Europe/Prague')::date`;
  return rows[0]?.full ? "over_budget" : "building_over_budget";
}

function bumpConversation(tx: Tx, conversationId: string) {
  return tx.conversation.update({
    where: { id: conversationId },
    data: { turnCount: { increment: 1 }, lastMessageAt: new Date() },
    select: { id: true },
  });
}

async function loadHistory(tx: Tx, conversationId: string): Promise<HistoryTurn[]> {
  const messages = await tx.message.findMany({
    where: { conversationId },
    orderBy: { createdAt: "asc" },
    select: { role: true, status: true, content: true, citationsRevoked: true },
  });
  const turns: HistoryTurn[] = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    const question = messages[i];
    const answer = messages[i + 1];
    if (question?.role !== "user" || answer?.role !== "assistant") continue;
    // A revoked answer may repeat what the asker can no longer see.
    if (answer.status === "complete" && !answer.citationsRevoked) {
      turns.push({ question: question.content, answer: plainAnswer(answer.content, false) });
    }
    i++;
  }
  return turns.slice(-HISTORY_TURNS);
}

export interface FinishTurnInput {
  conversationId: string;
  callId: string;
  status: "complete" | "refused" | "failed";
  content: string;
  citations: Citation[];
  sources: LensPassage[];
  model: string;
  promptVersion: string;
  /** Released calls cost nothing against the allowance (model failure). */
  settlement:
    | {
        released: false;
        usage: TokenUsage;
        costMicroUsd: number;
        latencyMs: number;
        stopReason: string | null;
        refusalCategory: string | null;
      }
    | { released: true; latencyMs: number };
}

/** Stores the answer and settles its cost in one transaction. */
export async function finishTurn(
  viewer: BuildingMember,
  input: FinishTurnInput,
): Promise<{ answerId: string }> {
  return withUser(viewer, async (tx) => {
    const answer = await tx.message.create({
      data: {
        conversationId: input.conversationId,
        buildingId: viewer.buildingId,
        userId: viewer.userId,
        role: "assistant",
        status: input.status,
        content: input.content,
        citations: storedCitations(input.citations),
        sources: input.sources as unknown as Prisma.InputJsonValue,
        citedDocumentIds: [...new Set(input.citations.map((c) => c.documentId))],
        model: input.model,
        promptVersion: input.promptVersion,
        aiCallId: input.callId,
      },
      select: { id: true },
    });
    await bumpConversation(tx, input.conversationId);
    const s = input.settlement;
    if (s.released) {
      await tx.$executeRaw`
        select app.settle_ai_call(${input.callId}::uuid, 0::bigint, 0, 0, 0, 0,
          ${s.latencyMs}::int, 'error', null, true)`;
    } else {
      await tx.$executeRaw`
        select app.settle_ai_call(${input.callId}::uuid, ${s.costMicroUsd}::bigint,
          ${s.usage.inputTokens}::int, ${s.usage.outputTokens}::int,
          ${s.usage.cacheReadTokens}::int, ${s.usage.cacheWriteTokens}::int,
          ${s.latencyMs}::int, ${s.stopReason}, ${s.refusalCategory}, false)`;
    }
    return { answerId: answer.id };
  });
}

const storedCitations = (citations: Citation[]) =>
  citations.map(({ revoked: _revoked, ...rest }) => rest) as unknown as Prisma.InputJsonValue;

// ─── reading ───────────────────────────────────────────────────────────────

export const StoredCitation = z.object({
  n: z.number().int(),
  chunkId: z.uuid(),
  documentId: z.uuid(),
  title: z.string(),
  documentDate: z.string().nullable(),
  heading: z.string().nullable(),
  page: z.number().int(),
  charStart: z.number().int(),
  charEnd: z.number().int(),
  quote: z.string().nullable(),
  visibility: z.enum(VISIBILITIES),
  unitLabel: z.string().nullable(),
  superseded: z.boolean(),
});
const StoredSource = z.object({
  rank: z.number().int(),
  chunkId: z.uuid(),
  documentId: z.uuid(),
  title: z.string(),
  page: z.number().int(),
  heading: z.string().nullable(),
  visibility: z.enum(VISIBILITIES),
  unitLabel: z.string().nullable(),
  superseded: z.boolean(),
  cited: z.number().int().nullable(),
});

export interface AnswerView {
  id: string;
  status: "complete" | "not_found" | "refused" | "failed";
  content: string;
  citations: Citation[];
  sources: LensPassage[];
  /** One of the sources is no longer visible to the reader (C§22.8 banner). */
  revoked: boolean;
  createdAt: Date;
}

export interface TurnView {
  question: { id: string; content: string; createdAt: Date };
  answer: AnswerView | null;
}

export interface ConversationView {
  id: string;
  title: string;
  turnCount: number;
  turns: TurnView[];
}

/**
 * One conversation of the viewer, or null (someone else's, deleted, or in
 * another building: the policy hides it). Every stored citation and source
 * is re-checked against the chunks the reader may see now: a quote or a
 * title from a source that narrowed or was deleted is never shown (AC18).
 */
export async function getConversation(
  viewer: BuildingMember,
  conversationId: string,
): Promise<ConversationView | null> {
  return withUser(viewer, async (tx) => {
    const conversation = await tx.conversation.findFirst({
      where: { id: conversationId, buildingId: viewer.buildingId },
      select: {
        id: true,
        title: true,
        turnCount: true,
        messages: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            role: true,
            status: true,
            content: true,
            citations: true,
            sources: true,
            createdAt: true,
          },
        },
      },
    });
    if (!conversation) return null;

    const parsed = conversation.messages.map((m) => ({
      ...m,
      citations: z.array(StoredCitation).catch([]).parse(m.citations),
      sources: z.array(StoredSource).catch([]).parse(m.sources),
    }));
    const chunkIds = new Set(
      parsed.flatMap((m) => [...m.citations, ...m.sources].map((c) => c.chunkId)),
    );
    const visible = new Set(
      chunkIds.size === 0
        ? []
        : (
            await tx.chunk.findMany({
              where: { id: { in: [...chunkIds] }, document: { deletedAt: null } },
              select: { id: true },
            })
          ).map((c) => c.id),
    );

    const turns: TurnView[] = [];
    for (const message of parsed) {
      if (message.role === "user") {
        turns.push({
          question: { id: message.id, content: message.content, createdAt: message.createdAt },
          answer: null,
        });
        continue;
      }
      const turn = turns.at(-1);
      if (!turn || turn.answer) continue;
      const citations = message.citations.map((c): Citation => {
        const revoked = !visible.has(c.chunkId);
        return revoked
          ? { ...c, title: "", heading: null, documentDate: null, quote: null, revoked }
          : { ...c, revoked };
      });
      turn.answer = {
        id: message.id,
        status: message.status,
        content: message.content,
        citations,
        sources: message.sources.filter((s) => visible.has(s.chunkId)),
        revoked: citations.some((c) => c.revoked),
        createdAt: message.createdAt,
      };
    }
    return {
      id: conversation.id,
      title: conversation.title,
      turnCount: conversation.turnCount,
      turns,
    };
  });
}

export interface ConversationSummary {
  id: string;
  title: string;
  lastMessageAt: Date;
}

/** The viewer's recent conversations in this building, newest first. */
export async function listConversations(
  viewer: BuildingMember,
  limit = 30,
): Promise<ConversationSummary[]> {
  return (await listConversationsPage(viewer, null, limit)).items;
}

/**
 * One page of the viewer's conversations (QA GAP-3): keyset on
 * (last_message_at desc, id desc), so equal times keep a stable order and
 * older pages are reachable; the cursor is opaque to the client.
 */
export async function listConversationsPage(
  viewer: BuildingMember,
  cursorRaw: string | null,
  limit = 30,
): Promise<{ items: ConversationSummary[]; nextCursor: string | null }> {
  const cursor = cursorRaw ? decodeCursor(cursorRaw) : null;
  // A cursor that does not decode is no page at all, never page 1 again (cf. QA-04).
  if (cursorRaw && !cursor) return { items: [], nextCursor: null };
  const rows = await withUser(viewer, (tx) =>
    tx.conversation.findMany({
      where: {
        buildingId: viewer.buildingId,
        userId: viewer.userId,
        ...(cursor
          ? {
              OR: [
                { lastMessageAt: { lt: new Date(cursor.t) } },
                { lastMessageAt: new Date(cursor.t), id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: { id: true, title: true, lastMessageAt: true },
    }),
  );
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ t: last.lastMessageAt.toISOString(), id: last.id })
        : null,
  };
}

/** The asker's unit labels, for the lens sentence ("as the owner of unit 12"). */
export async function askerUnitLabels(viewer: BuildingMember): Promise<string[]> {
  if (viewer.unitIds.length === 0) return [];
  const units = await withUser(viewer, (tx) =>
    tx.unit.findMany({
      where: { id: { in: viewer.unitIds }, buildingId: viewer.buildingId },
      select: { label: true },
    }),
  );
  return units.map((u) => u.label).sort((a, b) => a.localeCompare(b, "cs", { numeric: true }));
}
