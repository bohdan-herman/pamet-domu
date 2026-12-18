import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { DocType } from "@/lib/documents";
import type { Verification, VerifyDetail } from "@/lib/extraction";
import type { VerifiedField } from "@/server/ai/verify";
import type { Tx } from "@/server/db/context";
import { withUser, type Viewer } from "@/server/db/rls";
import { deriveRegisters, type FieldRow } from "@/server/registers/derive";
import type { StepRef } from "./ingest";
import { completeStep } from "./ingest";

/**
 * Extraction state of one document (M4, architecture § 7.2): pass-1 fields
 * with their verification, pass-2 updates, and the register rows derived
 * from them. Every function runs as the uploader (ingestion) or the
 * reviewing board member, under RLS: only the board can read or write any
 * of it.
 */

export interface ExtractionInput {
  docType: DocType;
  fileSha256: string;
  visibility: "board" | "owners" | "unit";
  pages: { pageNo: number; text: string }[];
}

export async function loadExtractionInput(
  viewer: Viewer,
  documentId: string,
): Promise<ExtractionInput | null> {
  return withUser(viewer, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, deletedAt: null },
      select: { docType: true, fileSha256: true, visibility: true },
    });
    if (!document) return null;
    const pages = await tx.documentPage.findMany({
      where: { documentId },
      select: { pageNo: true, text: true },
      orderBy: { pageNo: "asc" },
    });
    return { ...document, pages };
  });
}

type Next = (StepRef & { buildingId: string; runId: string }) | null;

/**
 * Stores pass 1: the document's pending fields are replaced; fields the
 * board has already confirmed or rejected stay as they are (a re-run never
 * undoes a review). The step completes in the same transaction, with the
 * next step queued, or with the reason extraction produced nothing.
 */
export async function saveExtraction(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string },
  input: { fields: VerifiedField[]; aiCallId: string | null; failure: string | null },
  next: Next,
): Promise<void> {
  await withUser(viewer, async (tx) => {
    await tx.extractedField.deleteMany({
      where: { documentId: ref.documentId, reviewStatus: "pending" },
    });
    if (input.fields.length > 0) {
      await tx.extractedField.createMany({
        data: input.fields.map((field, ordinal) => ({
          documentId: ref.documentId,
          buildingId: ref.buildingId,
          entityType: field.entityType,
          entityKey: field.entityKey,
          ordinal,
          fieldKey: field.fieldKey,
          valueJson: field.value as Prisma.InputJsonValue,
          quote: field.quote.slice(0, 600),
          pageNo: field.location?.page ?? field.page,
          charStart: field.location?.start ?? null,
          charEnd: field.location?.end ?? null,
          verification: field.verification,
          verifyDetail: field.detail,
          aiCallId: input.aiCallId,
        })),
        skipDuplicates: true,
      });
    }
    await completeStep(tx, stepId, next, input.failure);
  });
}

export interface UnverifiedField {
  id: string;
  fieldKey: string;
  entityKey: string;
  value: unknown;
}

/** Pending unverified fields of a document, in display order (pass 2 input). */
export async function loadUnverified(
  viewer: Viewer,
  documentId: string,
  limit: number,
): Promise<UnverifiedField[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.extractedField.findMany({
      where: { documentId, reviewStatus: "pending", verification: "unverified" },
      select: { id: true, fieldKey: true, entityKey: true, valueJson: true },
      orderBy: { ordinal: "asc" },
      take: limit,
    }),
  );
  return rows.map((row) => ({ ...row, value: row.valueJson }));
}

export interface RecheckUpdate {
  fieldId: string;
  verification: Verification;
  detail: VerifyDetail;
  quote: string;
  page: number;
  charStart: number;
  charEnd: number;
  aiCallId: string;
}

/** Applies pass 2 to fields still pending and completes the step. */
export async function saveRecheck(
  viewer: Viewer,
  stepId: string,
  updates: RecheckUpdate[],
  next: Next,
): Promise<void> {
  await withUser(viewer, async (tx) => {
    for (const update of updates) {
      await tx.extractedField.updateMany({
        where: { id: update.fieldId, reviewStatus: "pending" },
        data: {
          verification: update.verification,
          verifyDetail: update.detail,
          quote: update.quote.slice(0, 600),
          pageNo: update.page,
          charStart: update.charStart,
          charEnd: update.charEnd,
          aiCallId: update.aiCallId,
        },
      });
    }
    await completeStep(tx, stepId, next, null);
  });
}

/** The last step: registers from the fields, then the document waits for review. */
export async function finishDerive(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string },
): Promise<void> {
  await withUser(viewer, async (tx) => {
    await syncDocumentRegisters(tx, ref.buildingId, ref.documentId);
    await tx.document.update({
      where: { id: ref.documentId },
      data: { status: "review", processingError: null },
    });
    await completeStep(tx, stepId, null, null);
  });
}

const day = (iso: string | null): Date | null => (iso ? new Date(`${iso}T00:00:00Z`) : null);

/**
 * Re-derives a document's register rows and deadlines from its fields and
 * upserts them by (document, entity key); rows whose entity disappeared
 * (rejected, or no longer extracted) are deleted. Board-only decisions are
 * kept: supersession on resolutions, and the status of a deadline the
 * board already closed. Runs inside the caller's transaction.
 */
export async function syncDocumentRegisters(
  tx: Tx,
  buildingId: string,
  documentId: string,
): Promise<void> {
  const document = await tx.document.findUniqueOrThrow({
    where: { id: documentId },
    select: { visibility: true, documentDate: true },
  });
  const fields = await tx.extractedField.findMany({
    where: { documentId },
    select: {
      fieldKey: true,
      entityKey: true,
      valueJson: true,
      reviewStatus: true,
      pageNo: true,
      charStart: true,
      charEnd: true,
    },
    orderBy: { ordinal: "asc" },
  });
  const rows: FieldRow[] = fields.map((f) => ({ ...f, value: f.valueJson }));
  const derived = deriveRegisters(rows, {
    visibility: document.visibility,
    documentDate: document.documentDate?.toISOString().slice(0, 10) ?? null,
  });
  const where = { buildingId, documentId };

  await tx.resolution.deleteMany({
    where: { ...where, entityKey: { notIn: derived.resolutions.map((r) => r.entityKey) } },
  });
  for (const r of derived.resolutions) {
    const data = {
      meetingDate: day(r.meetingDate),
      number: r.number,
      title: r.title,
      text: r.text,
      outcome: r.outcome,
      votesFor: r.votesFor,
      votesAgainst: r.votesAgainst,
      votesAbstain: r.votesAbstain,
      totalVotes: r.totalVotes,
      presentShare: r.presentShare,
      topic: r.topic,
      sourcePage: r.sourcePage,
      charStart: r.charStart,
      charEnd: r.charEnd,
      reviewStatus: r.reviewStatus,
    };
    await tx.resolution.upsert({
      where: { documentId_entityKey: { documentId, entityKey: r.entityKey } },
      create: {
        ...data,
        buildingId,
        documentId,
        entityKey: r.entityKey,
        // Overwritten from the document by the copy trigger (TB2 T).
        visibility: document.visibility,
        published: false,
      },
      update: data,
    });
  }

  await tx.contract.deleteMany({
    where: { ...where, entityKey: { notIn: derived.contracts.map((c) => c.entityKey) } },
  });
  for (const c of derived.contracts) {
    const data = {
      counterpartyName: c.counterpartyName,
      counterpartyIco: c.counterpartyIco,
      subject: c.subject,
      signedOn: day(c.signedOn),
      priceMinor: c.priceMinor === null ? null : BigInt(c.priceMinor),
      pricePeriod: c.pricePeriod,
      vatIncluded: c.vatIncluded,
      startDate: day(c.startDate),
      endDate: day(c.endDate),
      noticePeriodAmount: c.noticePeriod?.amount ?? null,
      noticePeriodUnit: c.noticePeriod?.unit ?? null,
      autoRenewal: c.autoRenewal,
      nextNoticeOn: day(c.nextNoticeOn),
      sourcePage: c.sourcePage,
      charStart: c.charStart,
      charEnd: c.charEnd,
      reviewStatus: c.reviewStatus,
    };
    await tx.contract.upsert({
      where: { documentId_entityKey: { documentId, entityKey: c.entityKey } },
      create: { ...data, buildingId, documentId, entityKey: c.entityKey },
      update: data,
    });
  }

  await tx.inspection.deleteMany({
    where: { ...where, entityKey: { notIn: derived.inspections.map((i) => i.entityKey) } },
  });
  for (const i of derived.inspections) {
    const data = {
      equipment: i.equipment,
      performedOn: new Date(`${i.performedOn}T00:00:00Z`),
      result: i.result,
      nextDueOn: day(i.nextDueOn),
      inspectorName: i.inspectorName,
      defectsCount: i.defectsCount,
      sourcePage: i.sourcePage,
      charStart: i.charStart,
      charEnd: i.charEnd,
      reviewStatus: i.reviewStatus,
    };
    await tx.inspection.upsert({
      where: { documentId_entityKey: { documentId, entityKey: i.entityKey } },
      create: {
        ...data,
        buildingId,
        documentId,
        entityKey: i.entityKey,
        visibility: document.visibility,
        published: false,
      },
      update: data,
    });
  }

  await tx.obligation.deleteMany({
    where: { ...where, entityKey: { notIn: derived.obligations.map((o) => o.entityKey) } },
  });
  for (const o of derived.obligations) {
    const data = {
      source: o.source,
      title: o.title,
      detail: o.detail,
      dueOn: new Date(`${o.dueOn}T00:00:00Z`),
      visibility: o.visibility,
      pageNo: o.pageNo,
      reviewStatus: o.reviewStatus,
    };
    const existing = await tx.obligation.findFirst({
      where: { documentId, entityKey: o.entityKey },
      select: { id: true, dueOnSetByBoard: true },
    });
    if (existing) {
      // status / completedAt are the board's decision and stay; so does a
      // date the board postponed to (QA-07).
      const { dueOn, ...rest } = data;
      await tx.obligation.update({
        where: { id: existing.id },
        data: existing.dueOnSetByBoard ? rest : { ...rest, dueOn },
      });
    } else {
      await tx.obligation.create({
        data: { ...data, buildingId, documentId, entityKey: o.entityKey },
      });
    }
  }

  for (const i of derived.inspections) {
    if (i.reviewStatus === "confirmed") {
      await closeOlderInspectionDeadlines(tx, buildingId, documentId, i);
    }
  }
}

/**
 * A confirmed inspection replaces the "next inspection" deadline of every
 * older inspection of the same equipment (design review M8 m-21): the 2026
 * gas revision was done, so "Příští revize: Plyn" from the 2025 report is
 * closed instead of staying overdue beside the new date. Only open,
 * document-derived deadlines of strictly older inspections are touched.
 */
async function closeOlderInspectionDeadlines(
  tx: Tx,
  buildingId: string,
  documentId: string,
  inspection: ReturnType<typeof deriveRegisters>["inspections"][number],
): Promise<void> {
  await tx.obligation.updateMany({
    where: {
      buildingId,
      source: "inspection_due",
      entityKey: "inspection:due",
      status: "open",
      documentId: { not: documentId },
      document: {
        deletedAt: null,
        inspections: {
          some: {
            equipment: inspection.equipment,
            performedOn: { lt: new Date(`${inspection.performedOn}T00:00:00Z`) },
          },
        },
      },
    },
    data: { status: "done", completedAt: new Date() },
  });
}
