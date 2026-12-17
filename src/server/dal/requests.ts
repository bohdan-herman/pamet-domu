import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import { withUser } from "@/server/db/rls";
import type { Citation } from "@/lib/ask";
import { snippet, storedReply, type RequestCategory, type RequestStatus } from "@/lib/inbox";
import { audit } from "./audit";
import { StoredCitation } from "./conversations";
import { decodeCursor, encodeCursor } from "./documents";

/**
 * Requests to the board (US-13, architecture § 6.1): the author and the
 * board see a request and its thread, nobody else (RLS). Every function
 * runs as the viewer, so a request the viewer may not see is "not found".
 * Read state is per member: a request is unread when something arrived
 * after the member last opened it (`request_reads`).
 */

export const PAGE_SIZE = 20;

export interface RequestRow {
  id: string;
  subject: string;
  category: RequestCategory;
  status: RequestStatus;
  authorName: string;
  authorUnits: string;
  isOwn: boolean;
  lastActivityAt: Date;
  snippet: string;
  messageCount: number;
  unread: boolean;
  fromAsk: boolean;
}

export interface RequestFilters {
  status: RequestStatus | null;
  category: RequestCategory | null;
}

const ROW_SELECT = {
  id: true,
  subject: true,
  category: true,
  status: true,
  authorId: true,
  authorName: true,
  authorUnits: true,
  lastActivityAt: true,
  originQuestion: true,
  messages: { orderBy: { createdAt: "asc" }, take: 1, select: { body: true } },
  _count: { select: { messages: true } },
} satisfies Prisma.RequestSelect;

type RowRecord = Prisma.RequestGetPayload<{ select: typeof ROW_SELECT }>;

function toRow(viewer: BuildingMember, r: RowRecord, readAt: Date | undefined): RequestRow {
  return {
    id: r.id,
    subject: r.subject,
    category: r.category,
    status: r.status,
    authorName: r.authorName,
    authorUnits: r.authorUnits,
    isOwn: r.authorId === viewer.userId,
    lastActivityAt: r.lastActivityAt,
    snippet: snippet(r.messages[0]?.body ?? ""),
    messageCount: r._count.messages,
    unread: !readAt || readAt < r.lastActivityAt,
    fromAsk: r.originQuestion !== null,
  };
}

/**
 * One keyset page of the inbox (C§20), newest activity first, filtered by
 * status and category. RLS decides whose requests: all of them for the
 * board, the viewer's own for an owner. A cursor that does not decode is
 * an empty page, never page 1 again (QA-04): the client would append it.
 */
export async function listRequests(
  viewer: BuildingMember,
  filters: RequestFilters,
  cursorRaw: string | null = null,
): Promise<{ items: RequestRow[]; nextCursor: string | null }> {
  const cursor = cursorRaw ? decodeCursor(cursorRaw) : null;
  if (cursorRaw && !cursor) return { items: [], nextCursor: null };
  return withUser(viewer, async (tx) => {
    const rows = await tx.request.findMany({
      where: {
        buildingId: viewer.buildingId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.category ? { category: filters.category } : {}),
        ...(cursor
          ? {
              OR: [
                { lastActivityAt: { lt: new Date(cursor.t) } },
                { lastActivityAt: new Date(cursor.t), id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ lastActivityAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      select: ROW_SELECT,
    });
    const page = rows.slice(0, PAGE_SIZE);
    const reads = await readsOf(
      tx,
      viewer,
      page.map((r) => r.id),
    );
    const last = page.at(-1);
    return {
      items: page.map((r) => toRow(viewer, r, reads.get(r.id))),
      nextCursor:
        rows.length > PAGE_SIZE && last
          ? encodeCursor({ t: last.lastActivityAt.toISOString(), id: last.id })
          : null,
    };
  });
}

async function readsOf(tx: Tx, viewer: BuildingMember, ids: string[]) {
  if (ids.length === 0) return new Map<string, Date>();
  const reads = await tx.requestRead.findMany({
    where: { requestId: { in: ids }, userId: viewer.userId },
    select: { requestId: true, readAt: true },
  });
  return new Map(reads.map((r) => [r.requestId, r.readAt]));
}

export interface InboxCounts {
  open: number;
  answered: number;
  closed: number;
  unread: number;
}

/** The chips' and the tab's numbers (04-screens § 11), one statement under RLS. */
export async function countRequests(viewer: BuildingMember): Promise<InboxCounts> {
  const [row] = await withUser(
    viewer,
    (tx) => tx.$queryRaw<{ open: number; answered: number; closed: number; unread: number }[]>`
      select count(*) filter (where r.status = 'open')::int as open,
             count(*) filter (where r.status = 'answered')::int as answered,
             count(*) filter (where r.status = 'closed')::int as closed,
             count(*) filter (where rr.read_at is null
                                 or rr.read_at < r.last_activity_at)::int as unread
        from public.requests r
        left join public.request_reads rr
          on rr.request_id = r.id and rr.user_id = ${viewer.userId}::uuid
       where r.building_id = ${viewer.buildingId}::uuid`,
  );
  return row ?? { open: 0, answered: 0, closed: 0, unread: 0 };
}

/** The navigation count: requests with something the viewer has not read. */
export async function countUnreadRequests(viewer: BuildingMember): Promise<number> {
  return (await countRequests(viewer)).unread;
}

// ─── thread ────────────────────────────────────────────────────────────────

export interface ThreadMessage {
  id: string;
  authorName: string;
  isBoardReply: boolean;
  isOwn: boolean;
  /** Plain text; citation markers (private-use characters) where a reply cites. */
  body: string;
  citations: Citation[];
  aiDrafted: boolean;
  aiEdited: boolean;
  createdAt: Date;
}

export interface ThreadView {
  id: string;
  subject: string;
  category: RequestCategory;
  status: RequestStatus;
  authorName: string;
  authorUnits: string;
  isOwn: boolean;
  /** The question from Ask, when the request came from there (M5.3). */
  originQuestion: string | null;
  /** The author's own conversation, when she attached the link; null for everyone else. */
  answerConversationId: string | null;
  unreadBefore: Date | null;
  createdAt: Date;
  messages: ThreadMessage[];
}

/**
 * One request and its messages, or null (not visible: someone else's, in
 * another building, or gone). Citations of board replies are checked
 * against what the reader may see now: an owner reads a board-only source
 * as "neveřejný zdroj", without its title or quote (C§24, AC18).
 */
export async function getRequestThread(
  viewer: BuildingMember,
  requestId: string,
): Promise<ThreadView | null> {
  return withUser(viewer, async (tx) => {
    const request = await tx.request.findFirst({
      where: { id: requestId, buildingId: viewer.buildingId },
      select: {
        id: true,
        subject: true,
        category: true,
        status: true,
        authorId: true,
        authorName: true,
        authorUnits: true,
        originQuestion: true,
        answerLink: true,
        fromMessageId: true,
        createdAt: true,
        messages: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            authorId: true,
            authorName: true,
            isBoardReply: true,
            body: true,
            citations: true,
            aiDrafted: true,
            aiEdited: true,
            createdAt: true,
          },
        },
      },
    });
    if (!request) return null;

    const parsed = request.messages.map((m) => ({
      ...m,
      citations: z.array(StoredCitation).catch([]).parse(m.citations),
    }));
    const visible = await visibleChunks(
      tx,
      parsed.flatMap((m) => m.citations.map((c) => c.chunkId)),
    );
    const isOwn = request.authorId === viewer.userId;
    const answer =
      isOwn && request.answerLink && request.fromMessageId
        ? await tx.message.findFirst({
            where: { id: request.fromMessageId, buildingId: viewer.buildingId },
            select: { conversationId: true },
          })
        : null;
    const read = await tx.requestRead.findFirst({
      where: { requestId, userId: viewer.userId },
      select: { readAt: true },
    });

    return {
      id: request.id,
      subject: request.subject,
      category: request.category,
      status: request.status,
      authorName: request.authorName,
      authorUnits: request.authorUnits,
      isOwn,
      originQuestion: request.originQuestion,
      answerConversationId: answer?.conversationId ?? null,
      unreadBefore: read?.readAt ?? null,
      createdAt: request.createdAt,
      messages: parsed.map((m) => ({
        id: m.id,
        authorName: m.authorName,
        isBoardReply: m.isBoardReply,
        isOwn: m.authorId === viewer.userId,
        body: m.body,
        citations: m.citations.map((c): Citation => {
          const revoked = !visible.has(c.chunkId);
          return revoked
            ? { ...c, title: "", heading: null, documentDate: null, quote: null, revoked }
            : { ...c, revoked };
        }),
        aiDrafted: m.aiDrafted,
        aiEdited: m.aiEdited,
        createdAt: m.createdAt,
      })),
    };
  });
}

async function visibleChunks(tx: Tx, chunkIds: string[]): Promise<Set<string>> {
  if (chunkIds.length === 0) return new Set();
  const rows = await tx.chunk.findMany({
    where: { id: { in: [...new Set(chunkIds)] }, document: { deletedAt: null } },
    select: { id: true },
  });
  return new Set(rows.map((c) => c.id));
}

/** Opening a thread marks it read up to now (the unread dot clears, US-13). */
export async function markRequestRead(
  viewer: BuildingMember,
  requestId: string,
): Promise<{ ok: boolean }> {
  return withUser(viewer, async (tx) => {
    const request = await tx.request.findFirst({
      where: { id: requestId, buildingId: viewer.buildingId },
      select: { id: true },
    });
    if (!request) return { ok: false };
    await tx.$executeRaw`
      insert into public.request_reads (building_id, request_id, user_id, read_at)
      values (${viewer.buildingId}::uuid, ${requestId}::uuid, ${viewer.userId}::uuid, now())
      on conflict (request_id, user_id)
        do update set read_at = greatest(public.request_reads.read_at, excluded.read_at)`;
    return { ok: true };
  });
}

// ─── creating ──────────────────────────────────────────────────────────────

export type CreateRequestResult =
  { ok: true; requestId: string } | { ok: false; code: "not_found" };

interface NewRequest {
  subject: string;
  category: RequestCategory;
  body: string;
  idempotencyKey: string;
  /** From Ask: the question (read here under RLS, never taken from the client). */
  fromQuestion?: { questionId: string; answerLink: boolean };
}

/**
 * A new request with its first message ([Nový požadavek], or "Zeptat se
 * výboru" from Ask, C§22.8 and 04-screens § 13). From Ask, the request
 * carries the asker's question and, if she chose, a link to her answer
 * that opens only for her; never the conversation. The same key gives the
 * same request: a double tap or a retry creates one.
 */
export async function createRequest(
  viewer: BuildingMember,
  input: NewRequest,
): Promise<CreateRequestResult> {
  const existing = () =>
    withUser(viewer, (tx) =>
      tx.request.findFirst({
        where: { buildingId: viewer.buildingId, idempotencyKey: input.idempotencyKey },
        select: { id: true },
      }),
    );
  const found = await existing();
  if (found) return { ok: true, requestId: found.id };

  try {
    return await withUser(viewer, async (tx): Promise<CreateRequestResult> => {
      let origin: { questionId: string; question: string; answerLink: boolean } | null = null;
      if (input.fromQuestion) {
        const question = await tx.message.findFirst({
          where: {
            id: input.fromQuestion.questionId,
            buildingId: viewer.buildingId,
            role: "user",
          },
          select: { content: true },
        });
        if (!question) return { ok: false, code: "not_found" };
        origin = {
          questionId: input.fromQuestion.questionId,
          question: question.content,
          answerLink: input.fromQuestion.answerLink,
        };
      }
      const requestId = crypto.randomUUID();
      await tx.request.create({
        data: {
          id: requestId,
          buildingId: viewer.buildingId,
          authorId: viewer.userId,
          subject: input.subject,
          category: input.category,
          fromMessageId: origin?.questionId ?? null,
          originQuestion: origin?.question ?? null,
          answerLink: origin?.answerLink ?? false,
          idempotencyKey: input.idempotencyKey,
        },
        select: { id: true },
      });
      await tx.requestMessage.create({
        data: {
          requestId,
          buildingId: viewer.buildingId,
          authorId: viewer.userId,
          body: input.body,
          isBoardReply: viewer.role === "board",
        },
        select: { id: true },
      });
      // Through an assistant (MCP create_request): the trail says actor_kind mcp.
      if (viewer.mcpConnectionId) {
        await audit(tx, {
          buildingId: viewer.buildingId,
          action: "request.create",
          target: { type: "request", id: requestId },
          metadata: { connection: viewer.mcpConnectionId },
        });
      }
      return { ok: true, requestId };
    });
  } catch (error) {
    if (dbErrorInfo(error).sqlState !== SQLSTATE.uniqueViolation) throw error;
    const winner = await existing();
    if (!winner) throw error;
    return { ok: true, requestId: winner.id };
  }
}

/** The asker's requests made from these questions ("Odesláno výboru 20:42", 04-screens § 13). */
export async function requestsFromQuestions(
  viewer: BuildingMember,
  questionIds: string[],
): Promise<Map<string, { requestId: string; createdAt: Date }>> {
  if (questionIds.length === 0) return new Map();
  const rows = await withUser(viewer, (tx) =>
    tx.request.findMany({
      where: {
        buildingId: viewer.buildingId,
        authorId: viewer.userId,
        fromMessageId: { in: questionIds },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, fromMessageId: true, createdAt: true },
    }),
  );
  const sent = new Map<string, { requestId: string; createdAt: Date }>();
  for (const row of rows) {
    if (row.fromMessageId && !sent.has(row.fromMessageId)) {
      sent.set(row.fromMessageId, { requestId: row.id, createdAt: row.createdAt });
    }
  }
  return sent;
}

// ─── replying ──────────────────────────────────────────────────────────────

/** A source the client claims for a reply; the server checks it against the chunk. */
export interface ClaimedCitation {
  n: number;
  chunkId: string;
  page: number;
  charStart: number;
  charEnd: number;
  quote: string;
}

export type ReplyResult =
  | { ok: true; authorName: string; authorUnits: string }
  | { ok: false; code: "not_found" | "invalid" };

/**
 * A message in a thread. The board's reply may cite sources from a draft:
 * each is re-read under the board's RLS and kept only if its quote is a
 * verbatim part of that passage on a page it spans, so a reply never
 * carries a quote no document says. An AI-drafted reply says whether a
 * human edited it (C§24). The board may set the status in the same step.
 */
export async function replyToRequest(
  viewer: BuildingMember,
  input: {
    requestId: string;
    text: string;
    citations: ClaimedCitation[];
    aiDrafted: boolean;
    aiEdited: boolean;
    statusAfter: RequestStatus | null;
  },
): Promise<ReplyResult> {
  const board = viewer.role === "board";
  return withUser(viewer, async (tx): Promise<ReplyResult> => {
    const request = await tx.request.findFirst({
      where: { id: input.requestId, buildingId: viewer.buildingId },
      select: { id: true, authorName: true, authorUnits: true },
    });
    if (!request) return { ok: false, code: "not_found" };

    const sources = board ? await verifiedSources(tx, viewer.buildingId, input.citations) : [];
    const { body, citations } = storedReply(input.text, sources);
    if (body === "") return { ok: false, code: "invalid" };
    await tx.requestMessage.create({
      data: {
        requestId: request.id,
        buildingId: viewer.buildingId,
        authorId: viewer.userId,
        body,
        citations: citations.map(
          ({ revoked: _revoked, ...rest }) => rest,
        ) as unknown as Prisma.InputJsonValue,
        isBoardReply: board,
        aiDrafted: board && input.aiDrafted,
        aiEdited: board && input.aiDrafted && input.aiEdited,
      },
      select: { id: true },
    });
    if (board && input.statusAfter) {
      await tx.request.update({
        where: { id: request.id },
        data: {
          status: input.statusAfter,
          closedAt: input.statusAfter === "closed" ? new Date() : null,
        },
        select: { id: true },
      });
    }
    return { ok: true, authorName: request.authorName, authorUnits: request.authorUnits };
  });
}

async function verifiedSources(
  tx: Tx,
  buildingId: string,
  claimed: ClaimedCitation[],
): Promise<Citation[]> {
  if (claimed.length === 0) return [];
  const chunks = await tx.chunk.findMany({
    // Only the request's building (security review L2): a board member of
    // two buildings cannot store one building's text in the other's thread.
    where: {
      id: { in: claimed.map((c) => c.chunkId) },
      buildingId,
      document: { deletedAt: null },
    },
    select: {
      id: true,
      documentId: true,
      text: true,
      heading: true,
      pageFrom: true,
      pageTo: true,
      visibility: true,
      superseded: true,
      document: {
        select: { title: true, documentDate: true, unit: { select: { label: true } } },
      },
    },
  });
  const byId = new Map(chunks.map((c) => [c.id, c]));
  return claimed.flatMap((claim): Citation[] => {
    const chunk = byId.get(claim.chunkId);
    if (
      !chunk ||
      claim.quote.trim() === "" ||
      !chunk.text.includes(claim.quote) ||
      claim.page < chunk.pageFrom ||
      claim.page > chunk.pageTo ||
      claim.charEnd <= claim.charStart
    ) {
      return [];
    }
    return [
      {
        n: claim.n,
        chunkId: chunk.id,
        documentId: chunk.documentId,
        title: chunk.document.title,
        documentDate: chunk.document.documentDate?.toISOString().slice(0, 10) ?? null,
        heading: chunk.heading,
        page: claim.page,
        charStart: claim.charStart,
        charEnd: claim.charEnd,
        quote: claim.quote,
        visibility: chunk.visibility,
        unitLabel: chunk.document.unit?.label ?? null,
        superseded: chunk.superseded,
        revoked: false,
      },
    ];
  });
}

/** Status and category from the thread header (board, 04-screens § 11). */
export async function updateRequest(
  board: BoardViewer,
  input: { requestId: string; status?: RequestStatus; category?: RequestCategory },
): Promise<{ ok: boolean }> {
  return withUser(board, async (tx) => {
    const updated = await tx.request.updateMany({
      where: { id: input.requestId, buildingId: board.buildingId },
      data: {
        ...(input.status
          ? { status: input.status, closedAt: input.status === "closed" ? new Date() : null }
          : {}),
        ...(input.category ? { category: input.category } : {}),
      },
    });
    return { ok: updated.count === 1 };
  });
}

/** The next unread request after this one ("Po odeslání otevřít další", desktop). */
export async function nextUnreadRequestId(
  viewer: BuildingMember,
  exceptId: string,
): Promise<string | null> {
  const rows = await withUser(
    viewer,
    (tx) => tx.$queryRaw<{ id: string }[]>`
      select r.id::text as id
        from public.requests r
        left join public.request_reads rr
          on rr.request_id = r.id and rr.user_id = ${viewer.userId}::uuid
       where r.building_id = ${viewer.buildingId}::uuid and r.status = 'open'
         and r.id <> ${exceptId}::uuid
         and (rr.read_at is null or rr.read_at < r.last_activity_at)
       order by r.last_activity_at desc, r.id desc
       limit 1`,
  );
  return rows[0]?.id ?? null;
}
