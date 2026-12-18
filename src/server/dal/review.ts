import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { DocType, DocStatus, Visibility } from "@/lib/documents";
import {
  isDeterministicallyVerified,
  isFieldKey,
  type FieldValue,
  type ReviewStatus,
  type RuleTopic,
  type Verification,
} from "@/lib/extraction";
import type { BoardViewer } from "@/server/auth/guards";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import { isValueOfKind } from "@/server/registers/derive";
import { audit } from "./audit";
import { syncDocumentRegisters } from "./extraction";

/**
 * The board's review of extracted fields (M4.6, US-07, 04-screens § 8).
 * Every action re-derives the document's register rows in the same
 * transaction, so a confirmed deadline exists the moment its fields are
 * confirmed, and a rejected key field removes its row.
 */

export interface ReviewQueueItem {
  documentId: string;
  title: string;
  docType: DocType;
  createdAt: string;
  pending: number;
  unverified: number;
  suspicious: boolean;
}

/** Documents waiting for the board: pending fields, or processed and never reviewed. */
export async function listReviewQueue(board: BoardViewer): Promise<ReviewQueueItem[]> {
  const rows = await withUser(
    board,
    (tx) =>
      tx.$queryRaw<
        {
          id: string;
          title: string;
          doc_type: DocType;
          created_at: Date;
          pending: number;
          unverified: number;
          suspicious_content: boolean;
        }[]
      >`
      select d.id, d.title, d.doc_type, d.created_at, d.suspicious_content,
             count(f.id) filter (where f.review_status = 'pending')::int as pending,
             count(f.id) filter (where f.review_status = 'pending'
                                   and f.verification = 'unverified')::int as unverified
        from public.documents d
        left join public.extracted_fields f on f.document_id = d.id
       where d.building_id = ${board.buildingId}::uuid
         and d.deleted_at is null
         and d.status in ('review', 'ready')
       group by d.id
      having d.status = 'review' or count(f.id) filter (where f.review_status = 'pending') > 0
       order by d.created_at, d.id
       limit 200`,
  );
  return rows.map((row) => ({
    documentId: row.id,
    title: row.title,
    docType: row.doc_type,
    createdAt: row.created_at.toISOString(),
    pending: row.pending,
    unverified: row.unverified,
    suspicious: row.suspicious_content,
  }));
}

export interface ReviewFieldDto {
  id: string;
  fieldKey: string;
  entityKey: string;
  value: FieldValue;
  originalValue: FieldValue | null;
  quote: string | null;
  pageNo: number | null;
  charStart: number | null;
  charEnd: number | null;
  verification: Verification;
  detail: string;
  reviewStatus: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface SupersessionProposal {
  resolutionId: string;
  number: string;
  meetingDate: string | null;
  text: string;
  candidates: {
    id: string;
    number: string;
    meetingDate: string | null;
    text: string;
    documentId: string;
    sourcePage: number | null;
  }[];
}

export interface DocumentReview {
  document: {
    id: string;
    title: string;
    docType: DocType;
    visibility: Visibility;
    published: boolean;
    status: DocStatus;
    suspicious: boolean;
  };
  fields: ReviewFieldDto[];
  /** extract_* when pass 1 produced nothing (the partial state with a retry). */
  extractionNote: string | null;
  obligations: {
    id: string;
    source: string;
    title: string;
    dueOn: string;
    visibility: "board" | "owners";
    reviewStatus: ReviewStatus;
  }[];
  supersession: SupersessionProposal[];
}

/** Topics where a later resolution may replace an earlier one (not elections or budgets). */
const SUPERSEDABLE = (topic: RuleTopic) => topic !== "governance" && topic !== "other";
const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

export async function loadDocumentReview(
  board: BoardViewer,
  documentId: string,
): Promise<DocumentReview | null> {
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: {
        id: true,
        title: true,
        docType: true,
        visibility: true,
        published: true,
        status: true,
        suspiciousContent: true,
        contentVersion: true,
      },
    });
    if (!document) return null;
    const [fields, step, obligations, resolutions] = await Promise.all([
      tx.extractedField.findMany({
        where: { documentId },
        orderBy: { ordinal: "asc" },
        select: {
          id: true,
          fieldKey: true,
          entityKey: true,
          valueJson: true,
          originalValueJson: true,
          quote: true,
          pageNo: true,
          charStart: true,
          charEnd: true,
          verification: true,
          verifyDetail: true,
          reviewStatus: true,
          reviewedById: true,
          reviewedAt: true,
        },
      }),
      tx.ingestStep.findFirst({
        where: { documentId, contentVersion: document.contentVersion, step: "extract" },
        select: { lastError: true },
      }),
      tx.obligation.findMany({
        where: { documentId },
        orderBy: { dueOn: "asc" },
        select: {
          id: true,
          source: true,
          title: true,
          dueOn: true,
          visibility: true,
          reviewStatus: true,
        },
      }),
      tx.resolution.findMany({
        where: {
          documentId,
          reviewStatus: "confirmed",
          outcome: "adopted",
          supersessionChecked: false,
        },
        select: { id: true, number: true, meetingDate: true, text: true, topic: true },
      }),
    ]);
    const reviewers = await tx.profile.findMany({
      where: {
        id: { in: [...new Set(fields.flatMap((f) => (f.reviewedById ? [f.reviewedById] : [])))] },
      },
      select: { id: true, displayName: true },
    });
    const nameOf = new Map(reviewers.map((r) => [r.id, r.displayName]));
    return {
      document: {
        id: document.id,
        title: document.title,
        docType: document.docType,
        visibility: document.visibility,
        published: document.published,
        status: document.status,
        suspicious: document.suspiciousContent,
      },
      fields: fields.map((f) => ({
        id: f.id,
        fieldKey: f.fieldKey,
        entityKey: f.entityKey,
        value: f.valueJson as FieldValue,
        originalValue: (f.originalValueJson ?? null) as FieldValue | null,
        quote: f.quote,
        pageNo: f.pageNo,
        charStart: f.charStart,
        charEnd: f.charEnd,
        verification: f.verification,
        detail: f.verifyDetail,
        reviewStatus: f.reviewStatus,
        reviewedBy: f.reviewedById ? (nameOf.get(f.reviewedById) ?? null) : null,
        reviewedAt: f.reviewedAt?.toISOString() ?? null,
      })),
      extractionNote: step?.lastError ?? null,
      obligations: obligations.map((o) => ({
        id: o.id,
        source: o.source,
        title: o.title,
        dueOn: o.dueOn.toISOString().slice(0, 10),
        visibility: o.visibility === "owners" ? "owners" : "board",
        reviewStatus: o.reviewStatus,
      })),
      supersession: await supersessionProposals(tx, board.buildingId, resolutions),
    };
  });
}

/**
 * Earlier adopted, confirmed, still-valid resolutions on the same topic
 * that a newly confirmed one may replace (computed, never stored until
 * the board answers).
 */
async function supersessionProposals(
  tx: Tx,
  buildingId: string,
  resolutions: {
    id: string;
    number: string;
    meetingDate: Date | null;
    text: string;
    topic: RuleTopic;
  }[],
): Promise<SupersessionProposal[]> {
  const proposals: SupersessionProposal[] = [];
  for (const r of resolutions) {
    if (!SUPERSEDABLE(r.topic) || !r.meetingDate) continue;
    const candidates = await tx.resolution.findMany({
      where: {
        buildingId,
        topic: r.topic,
        outcome: "adopted",
        reviewStatus: "confirmed",
        supersededById: null,
        id: { not: r.id },
        meetingDate: { lt: r.meetingDate },
      },
      orderBy: { meetingDate: "desc" },
      take: 3,
      select: {
        id: true,
        number: true,
        meetingDate: true,
        text: true,
        documentId: true,
        sourcePage: true,
      },
    });
    if (candidates.length === 0) continue;
    proposals.push({
      resolutionId: r.id,
      number: r.number,
      meetingDate: iso(r.meetingDate),
      text: r.text,
      candidates: candidates.map((c) => ({ ...c, meetingDate: iso(c.meetingDate) })),
    });
  }
  return proposals;
}

// ─── actions ───────────────────────────────────────────────────────────────

export type ReviewInput =
  | { fieldId: string; action: "confirm" | "reject" | "reset" }
  | { fieldId: string; action: "edit"; value: FieldValue };

export type ReviewResult =
  | {
      ok: true;
      documentId: string;
      newDeadlines: { title: string; dueOn: string; source: string }[];
    }
  | { ok: false; code: "not_found" | "invalid_value" };

/** After a change: rows re-derived, and the document `ready` once nothing is pending. */
async function afterReview(
  tx: Tx,
  board: BoardViewer,
  documentId: string,
): Promise<{ title: string; dueOn: string; source: string }[]> {
  const before = await tx.obligation.findMany({
    where: { documentId, reviewStatus: "confirmed" },
    select: { entityKey: true },
  });
  await syncDocumentRegisters(tx, board.buildingId, documentId);
  const pending = await tx.extractedField.count({ where: { documentId, reviewStatus: "pending" } });
  await tx.document.updateMany({
    where: { id: documentId, status: { in: ["review", "ready"] } },
    data: { status: pending === 0 ? "ready" : "review" },
  });
  const known = new Set(before.map((o) => o.entityKey));
  const after = await tx.obligation.findMany({
    where: { documentId, reviewStatus: "confirmed" },
    select: { entityKey: true, title: true, dueOn: true, source: true },
  });
  return after
    .filter((o) => !known.has(o.entityKey))
    .map((o) => ({ title: o.title, dueOn: o.dueOn.toISOString().slice(0, 10), source: o.source }));
}

export async function reviewField(board: BoardViewer, input: ReviewInput): Promise<ReviewResult> {
  return withUser(board, async (tx) => {
    const field = await tx.extractedField.findFirst({
      where: { id: input.fieldId, buildingId: board.buildingId },
      select: {
        id: true,
        documentId: true,
        fieldKey: true,
        valueJson: true,
        originalValueJson: true,
      },
    });
    if (!field || !isFieldKey(field.fieldKey)) return { ok: false, code: "not_found" };
    const reviewed = { reviewedById: board.userId, reviewedAt: new Date() };

    if (input.action === "edit") {
      if (!isValueOfKind(field.fieldKey, input.value)) return { ok: false, code: "invalid_value" };
      await tx.extractedField.update({
        where: { id: field.id },
        data: {
          valueJson: input.value as Prisma.InputJsonValue,
          // The model's value is kept once, however often the board edits.
          originalValueJson: (field.originalValueJson ?? field.valueJson) as Prisma.InputJsonValue,
          verification: "edited_by_board",
          verifyDetail: "edited",
          reviewStatus: "confirmed",
          ...reviewed,
        },
      });
    } else if (input.action === "reset") {
      await tx.extractedField.update({
        where: { id: field.id },
        data: { reviewStatus: "pending", reviewedById: null, reviewedAt: null },
      });
    } else {
      await tx.extractedField.update({
        where: { id: field.id },
        data: { reviewStatus: input.action === "confirm" ? "confirmed" : "rejected", ...reviewed },
      });
    }
    await audit(tx, {
      buildingId: board.buildingId,
      action: `review.${input.action}`,
      target: { type: "extracted_field", id: field.id },
      metadata: { field: field.fieldKey },
    });
    const newDeadlines = await afterReview(tx, board, field.documentId);
    return { ok: true, documentId: field.documentId, newDeadlines };
  });
}

export type BulkResult =
  | {
      ok: true;
      fieldIds: string[];
      newDeadlines: { title: string; dueOn: string; source: string }[];
    }
  | { ok: false; code: "not_found" };

/** "Potvrdit ověřené" (C§23): deterministically verified pending fields only. */
export async function confirmVerified(board: BoardViewer, documentId: string): Promise<BulkResult> {
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: { id: true },
    });
    if (!document) return { ok: false, code: "not_found" };
    const fields = await tx.extractedField.findMany({
      where: { documentId, reviewStatus: "pending" },
      select: { id: true, verification: true },
    });
    const ids = fields.filter((f) => isDeterministicallyVerified(f.verification)).map((f) => f.id);
    if (ids.length > 0) {
      await tx.extractedField.updateMany({
        where: { id: { in: ids }, reviewStatus: "pending" },
        data: { reviewStatus: "confirmed", reviewedById: board.userId, reviewedAt: new Date() },
      });
      await audit(tx, {
        buildingId: board.buildingId,
        action: "review.confirm_verified",
        target: { type: "document", id: documentId },
        metadata: { count: ids.length },
      });
    }
    const newDeadlines = await afterReview(tx, board, documentId);
    return { ok: true, fieldIds: ids, newDeadlines };
  });
}

/** Undo of a bulk confirm: the same fields back to pending. */
export async function resetFields(
  board: BoardViewer,
  documentId: string,
  fieldIds: string[],
): Promise<{ ok: boolean }> {
  return withUser(board, async (tx) => {
    const updated = await tx.extractedField.updateMany({
      where: { id: { in: fieldIds }, documentId, buildingId: board.buildingId },
      data: { reviewStatus: "pending", reviewedById: null, reviewedAt: null },
    });
    if (updated.count === 0) return { ok: false };
    await audit(tx, {
      buildingId: board.buildingId,
      action: "review.reset",
      target: { type: "document", id: documentId },
      metadata: { count: updated.count },
    });
    await afterReview(tx, board, documentId);
    return { ok: true };
  });
}

/** A document with nothing to extract (bylaws, letters) is reviewed by looking at it. */
export async function markReviewed(
  board: BoardViewer,
  documentId: string,
): Promise<{ ok: boolean }> {
  return withUser(board, async (tx) => {
    const pending = await tx.extractedField.count({
      where: { documentId, buildingId: board.buildingId, reviewStatus: "pending" },
    });
    if (pending > 0) return { ok: false };
    const updated = await tx.document.updateMany({
      where: { id: documentId, buildingId: board.buildingId, status: "review", deletedAt: null },
      data: { status: "ready" },
    });
    if (updated.count !== 1) return { ok: false };
    await audit(tx, {
      buildingId: board.buildingId,
      action: "document.reviewed",
      target: { type: "document", id: documentId },
    });
    return { ok: true };
  });
}

export type SupersessionResult = { ok: true } | { ok: false; code: "not_found" };

/**
 * The board answers a supersession proposal. "Yes" links the old
 * resolution to the new one and marks the old one's chunks superseded, so
 * answers label and down-weight them (ADR 0009); "No" only records that
 * the question was answered.
 */
export async function decideSupersession(
  board: BoardViewer,
  input: { resolutionId: string; supersedesId: string | null },
): Promise<SupersessionResult> {
  return withUser(board, async (tx) => {
    const resolution = await tx.resolution.findFirst({
      where: { id: input.resolutionId, buildingId: board.buildingId },
      select: { id: true, topic: true, meetingDate: true, supersededById: true },
    });
    if (!resolution) return { ok: false, code: "not_found" };
    if (input.supersedesId) {
      // Only a resolution in force replaces another, never itself: with no
      // successor of its own, linking it can never close a cycle (QA-08;
      // the database refuses one too).
      if (input.supersedesId === resolution.id || resolution.supersededById !== null) {
        return { ok: false, code: "not_found" };
      }
      const old = await tx.resolution.findFirst({
        where: {
          id: input.supersedesId,
          buildingId: board.buildingId,
          topic: resolution.topic,
          supersededById: null,
          ...(resolution.meetingDate ? { meetingDate: { lt: resolution.meetingDate } } : {}),
        },
        select: { id: true, documentId: true, sourcePage: true, charStart: true, charEnd: true },
      });
      if (!old) return { ok: false, code: "not_found" };
      await tx.resolution.update({
        where: { id: old.id },
        data: { supersededById: resolution.id },
      });
      if (old.sourcePage !== null && old.charStart !== null && old.charEnd !== null) {
        await markChunksSuperseded(tx, old.documentId, old.sourcePage, old.charStart, old.charEnd);
      }
    }
    await tx.resolution.update({
      where: { id: resolution.id },
      data: { supersessionChecked: true },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: input.supersedesId ? "resolution.supersede" : "resolution.keep",
      target: { type: "resolution", id: resolution.id },
      metadata: input.supersedesId ? { supersedes: input.supersedesId } : {},
    });
    return { ok: true };
  });
}

/** Chunks of the document that overlap the old resolution's text (offsets per page). */
async function markChunksSuperseded(
  tx: Tx,
  documentId: string,
  page: number,
  start: number,
  end: number,
): Promise<void> {
  await tx.$executeRaw`
    update public.chunks set superseded = true
     where document_id = ${documentId}::uuid
       and page_from <= ${page} and page_to >= ${page}
       and (page_from < ${page} or char_start < ${end})
       and (page_to > ${page} or char_end > ${start})`;
}

export type RetryExtractionResult =
  | { ok: true; contentVersion: number; uploaderId: string }
  | { ok: false; code: "not_found" | "not_retryable" };

/**
 * "Zkusit znovu" of the partial state (04-screens § 8): extraction finished
 * without fields (refusal, budget, invalid output) and runs again as the
 * uploader. Reviewed fields stay; the chain re-derives the registers.
 */
export async function retryExtraction(
  board: BoardViewer,
  documentId: string,
  runId: string,
): Promise<RetryExtractionResult> {
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: { contentVersion: true, uploadedById: true, status: true },
    });
    if (!document?.uploadedById) return { ok: false, code: "not_found" };
    const updated = await tx.ingestStep.updateMany({
      where: {
        documentId,
        contentVersion: document.contentVersion,
        step: "extract",
        status: "done",
        lastError: { startsWith: "extract_" },
      },
      data: { status: "pending", attempts: 0, runId, lastError: null, finishedAt: null },
    });
    if (updated.count === 0) return { ok: false, code: "not_retryable" };
    await audit(tx, {
      buildingId: board.buildingId,
      action: "document.extract_retry",
      target: { type: "document", id: documentId },
    });
    return { ok: true, contentVersion: document.contentVersion, uploaderId: document.uploadedById };
  });
}

/** The key of a field the board may review (to parse an edit by its kind). */
export async function loadFieldKey(board: BoardViewer, fieldId: string): Promise<string | null> {
  const field = await withUser(board, (tx) =>
    tx.extractedField.findFirst({
      where: { id: fieldId, buildingId: board.buildingId },
      select: { fieldKey: true },
    }),
  );
  return field?.fieldKey ?? null;
}
