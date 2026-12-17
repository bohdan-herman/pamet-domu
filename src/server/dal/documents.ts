import "server-only";
import { z } from "zod";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import type { Tx } from "@/server/db/context";
import { withUser } from "@/server/db/rls";
import type { DocStatus, DocType, Visibility } from "@/lib/documents";
import { INGEST_STEPS, type IngestStepName } from "@/server/queue/messages";
import { documentKey } from "@/server/storage/keys";
import { audit } from "./audit";

/** What a drive row and the document header show (no file key, no hash). */
export interface DocumentSummary {
  id: string;
  title: string;
  docType: DocType;
  visibility: Visibility;
  unitLabel: string | null;
  published: boolean;
  status: DocStatus;
  pageCount: number | null;
  documentDate: string | null; // ISO date
  createdAt: string; // ISO timestamp
  textSource: "pdf_text" | "ai_transcription" | "mixed" | null;
  suspicious: boolean;
  isSynthetic: boolean;
  sourceNote: string | null;
  processingError: string | null;
}

const SUMMARY_SELECT = {
  id: true,
  title: true,
  docType: true,
  visibility: true,
  unit: { select: { label: true } },
  published: true,
  status: true,
  pageCount: true,
  documentDate: true,
  createdAt: true,
  textSource: true,
  suspiciousContent: true,
  isSynthetic: true,
  sourceNote: true,
  processingError: true,
} as const;

type SummaryRow = {
  id: string;
  title: string;
  docType: DocType;
  visibility: Visibility;
  unit: { label: string } | null;
  published: boolean;
  status: DocStatus;
  pageCount: number | null;
  documentDate: Date | null;
  createdAt: Date;
  textSource: DocumentSummary["textSource"];
  suspiciousContent: boolean;
  isSynthetic: boolean;
  sourceNote: string | null;
  processingError: string | null;
};

const toSummary = (row: SummaryRow): DocumentSummary => ({
  id: row.id,
  title: row.title,
  docType: row.docType,
  visibility: row.visibility,
  unitLabel: row.unit?.label ?? null,
  published: row.published,
  status: row.status,
  pageCount: row.pageCount,
  documentDate: row.documentDate?.toISOString().slice(0, 10) ?? null,
  createdAt: row.createdAt.toISOString(),
  textSource: row.textSource,
  suspicious: row.suspiciousContent,
  isSynthetic: row.isSynthetic,
  sourceNote: row.sourceNote,
  processingError: row.processingError,
});

// ─── List (keyset) ─────────────────────────────────────────────────────────

/** Keyset position: the last row's (created_at, id), opaque to the client. */
const CursorSchema = z.object({ t: z.iso.datetime(), id: z.uuid() });
export type Cursor = z.infer<typeof CursorSchema>;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw || raw.length > 200) return null;
  try {
    const parsed = CursorSchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface DriveFilters {
  q?: string;
  docType?: DocType;
  year?: number;
  visibility?: Visibility;
  /** Board views: only documents waiting for review. */
  review?: boolean;
}

export const PAGE_SIZE = 20;

/** Lower case without diacritics: "VÝTAH" → "vytah" (as cs_simple folds). */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** At most this many words of a search become full-text terms. */
const MAX_SEARCH_TERMS = 8;

/**
 * The text side of a drive search as a tsquery: every word as a prefix,
 * all required ("revize 2019" → `revize:* & 2019:*`). Letters and digits
 * only, so the string is always valid; "" when nothing is left.
 */
export function driveTsQuery(q: string): string {
  const words = fold(q).match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)]
    .slice(0, MAX_SEARCH_TERMS)
    .map((w) => `${w}:*`)
    .join(" & ");
}

/** A LIKE pattern that matches `text` literally: `%`, `_` and `\` escaped. */
export const likeLiteral = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/**
 * Ids of the documents a drive search finds (04-screens § 6, "Hledat podle
 * názvu nebo textu"): the title contains the words regardless of case and
 * diacritics ("vytah" finds "VÝTAHU"), or the document's text matches every
 * word as a prefix (cs_simple folds diacritics too). Both sides run under
 * the viewer's RLS: an owner never matches the text of a chunk she may not
 * read, nor a document she may not see.
 */
async function searchMatches(tx: Tx, viewer: BuildingMember, q: string): Promise<string[]> {
  const pattern = likeLiteral(fold(q));
  const tsquery = driveTsQuery(q);
  const rows = await tx.$queryRaw<{ id: string }[]>`
    select d.id::text as id
      from public.documents d
     where d.building_id = ${viewer.buildingId}::uuid and d.deleted_at is null
       and (lower(public.unaccent(d.title)) like '%' || ${pattern} || '%'
            or (${tsquery} <> '' and exists (
                  select 1 from public.chunks c
                   where c.building_id = d.building_id and c.document_id = d.id
                     and c.tsv @@ to_tsquery('public.cs_simple', ${tsquery}))))`;
  return rows.map((row) => row.id);
}

function filterWhere(viewer: BuildingMember, filters: DriveFilters, matches: string[] | null) {
  return {
    buildingId: viewer.buildingId,
    deletedAt: null,
    ...(matches ? { id: { in: matches } } : {}),
    ...(filters.docType ? { docType: filters.docType } : {}),
    ...(filters.year
      ? {
          documentDate: {
            gte: new Date(Date.UTC(filters.year, 0, 1)),
            lt: new Date(Date.UTC(filters.year + 1, 0, 1)),
          },
        }
      : {}),
    ...(filters.visibility ? { visibility: filters.visibility } : {}),
    ...(filters.review ? { status: "review" as const } : {}),
  };
}

const listPage = async (
  tx: Tx,
  viewer: BuildingMember,
  filters: DriveFilters,
  cursor: Cursor | null,
  matches: string[] | null,
): Promise<DrivePage> => {
  const rows = await tx.document.findMany({
    where: {
      ...filterWhere(viewer, filters, matches),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: new Date(cursor.t) } },
              { createdAt: new Date(cursor.t), id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: SUMMARY_SELECT,
  });
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map(toSummary),
    nextCursor:
      rows.length > PAGE_SIZE && last
        ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id })
        : null,
  };
};

/** The search's matches, or null when there is no search. */
const searchOf = (tx: Tx, viewer: BuildingMember, filters: DriveFilters) =>
  filters.q ? searchMatches(tx, viewer, filters.q) : Promise.resolve(null);

export interface DrivePage {
  items: DocumentSummary[];
  nextCursor: string | null;
}

/**
 * One page of the drive, newest first (keyset on created_at, id; partial
 * index documents_drive_live_idx). RLS decides what each member sees: the
 * board everything live, owners published documents for all owners and the
 * letters of their units (architecture § 6.1).
 */
export async function listDocuments(
  viewer: BuildingMember,
  filters: DriveFilters,
  cursor: Cursor | null,
): Promise<DrivePage> {
  return withUser(viewer, async (tx) =>
    listPage(tx, viewer, filters, cursor, await searchOf(tx, viewer, filters)),
  );
}

export interface DriveCounts {
  total: number;
  review: number;
  unpublished: number;
  failed: number;
}

export interface Drive extends DrivePage {
  counts: DriveCounts;
  /** Years with dated documents, newest first (the "Rok" filter). */
  years: number[];
  /** The building's units, for the upload dialog (board only; [] for owners). */
  units: { id: string; label: string }[];
}

/**
 * Everything the drive page needs in ONE transaction (first page, counts,
 * years, units): each transaction costs a pooler round trip (perf.md).
 */
export async function loadDrive(viewer: BuildingMember, filters: DriveFilters): Promise<Drive> {
  return withUser(viewer, async (tx) => {
    const matches = await searchOf(tx, viewer, filters);
    const page = await listPage(tx, viewer, filters, null, matches);
    const groups = await tx.document.groupBy({
      by: ["status", "published"],
      where: filterWhere(viewer, filters, matches),
      _count: { _all: true },
    });
    const years = await tx.$queryRaw<{ year: number }[]>`
      select distinct extract(year from document_date)::int as year
        from public.documents
       where building_id = ${viewer.buildingId}::uuid and deleted_at is null
         and document_date is not null
       order by year desc
       limit 50`;
    const units =
      viewer.role === "board"
        ? await tx.unit.findMany({
            where: { buildingId: viewer.buildingId },
            select: { id: true, label: true },
            orderBy: { label: "asc" },
          })
        : [];
    const counts: DriveCounts = { total: 0, review: 0, unpublished: 0, failed: 0 };
    for (const group of groups) {
      const n = group._count._all;
      counts.total += n;
      if (group.status === "review") counts.review += n;
      if (group.status === "failed") counts.failed += n;
      if (!group.published) counts.unpublished += n;
    }
    return { ...page, counts, years: years.map((row) => row.year), units };
  });
}

// ─── Detail ────────────────────────────────────────────────────────────────

export interface DocumentDetail extends DocumentSummary {
  unitId: string | null;
  /** Pages whose text came from AI transcription (viewer banner). */
  transcribedPages: number[];
  /** Board only: ingestion steps of the current version, and the units. */
  steps: { step: string; status: string; error: string | null }[];
  /** Board only: when the current version's steps began and last finished. */
  processing: { startedAt: Date; finishedAt: Date } | null;
  units: { id: string; label: string }[];
}

/** A document the viewer may see, with what its page needs, in one transaction. */
export async function getDocumentDetail(
  viewer: BuildingMember,
  documentId: string,
): Promise<DocumentDetail | null> {
  if (!z.uuid().safeParse(documentId).success) return null;
  const board = viewer.role === "board";
  return withUser(viewer, async (tx) => {
    const row = await tx.document.findFirst({
      where: { id: documentId, buildingId: viewer.buildingId, deletedAt: null },
      select: { ...SUMMARY_SELECT, unitId: true, contentVersion: true },
    });
    if (!row) return null;
    const transcribed = await tx.documentPage.findMany({
      where: { documentId, textSource: "ai_transcription" },
      select: { pageNo: true },
      orderBy: { pageNo: "asc" },
    });
    const steps = board
      ? await tx.ingestStep.findMany({
          where: { documentId, contentVersion: row.contentVersion },
          select: { step: true, status: true, lastError: true, createdAt: true, finishedAt: true },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const finished = steps.flatMap((s) => (s.finishedAt ? [s.finishedAt.getTime()] : []));
    const first = steps[0];
    const units = board
      ? await tx.unit.findMany({
          where: { buildingId: viewer.buildingId },
          select: { id: true, label: true },
          orderBy: { label: "asc" },
        })
      : [];
    return {
      ...toSummary(row),
      unitId: row.unitId,
      transcribedPages: transcribed.map((page) => page.pageNo),
      steps: steps.map((s) => ({ step: s.step, status: s.status, error: s.lastError })),
      processing:
        first && finished.length > 0
          ? { startedAt: first.createdAt, finishedAt: new Date(Math.max(...finished)) }
          : null,
      units,
    };
  });
}

/** The object behind a document the viewer may read, or null (RLS decides). */
export async function getDocumentFile(
  viewer: BuildingMember,
  documentId: string,
): Promise<{ fileKey: string; sizeBytes: number } | null> {
  if (!z.uuid().safeParse(documentId).success) return null;
  return withUser(viewer, (tx) =>
    tx.document.findFirst({
      where: {
        id: documentId,
        buildingId: viewer.buildingId,
        deletedAt: null,
        status: { not: "uploading" },
      },
      select: { fileKey: true, sizeBytes: true },
    }),
  );
}

export interface IngestStatus {
  status: DocStatus;
  processingError: string | null;
  updatedAt: string;
  steps: { step: string; status: string; error: string | null }[];
}

/** Ingestion progress for the board's stage tracker (polled every 2 s). */
export async function getIngestStatus(
  board: BoardViewer,
  documentId: string,
): Promise<IngestStatus | null> {
  if (!z.uuid().safeParse(documentId).success) return null;
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: {
        status: true,
        processingError: true,
        updatedAt: true,
        contentVersion: true,
        ingestSteps: {
          select: { step: true, status: true, lastError: true, contentVersion: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!document) return null;
    return {
      status: document.status,
      processingError: document.processingError,
      updatedAt: document.updatedAt.toISOString(),
      steps: document.ingestSteps
        .filter((s) => s.contentVersion === document.contentVersion)
        .map((s) => ({ step: s.step, status: s.status, error: s.lastError })),
    };
  });
}

// ─── Upload ────────────────────────────────────────────────────────────────

export interface NewUpload {
  title: string;
  sizeBytes: number;
  sha256: string;
  visibility: Visibility;
  unitId?: string;
}

export type CreateUploadResult =
  | { ok: true; documentId: string; fileKey: string }
  | {
      ok: false;
      code: "duplicate";
      existing: { id: string; title: string; createdAt: string };
    }
  | { ok: false; code: "unit_not_found" };

/**
 * Creates the row for an upload (board only, RLS) with a random id and the
 * R2 key derived from it. One live copy of a file per building (AC8): a
 * finished duplicate is reported; an abandoned upload of the same file
 * (still `uploading`) is replaced.
 */
export async function createUpload(
  board: BoardViewer,
  input: NewUpload,
): Promise<CreateUploadResult> {
  const documentId = crypto.randomUUID();
  const fileKey = documentKey(board.buildingId, documentId, 1);
  try {
    return await withUser(board, async (tx) => {
      const existing = await tx.document.findFirst({
        where: { buildingId: board.buildingId, fileSha256: input.sha256, deletedAt: null },
        select: { id: true, title: true, createdAt: true, status: true },
      });
      if (existing && existing.status !== "uploading") {
        return {
          ok: false as const,
          code: "duplicate" as const,
          existing: {
            id: existing.id,
            title: existing.title,
            createdAt: existing.createdAt.toISOString(),
          },
        };
      }
      if (existing) {
        await tx.document.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
      }
      if (input.unitId) {
        const unit = await tx.unit.findFirst({
          where: { id: input.unitId, buildingId: board.buildingId },
          select: { id: true },
        });
        if (!unit) return { ok: false as const, code: "unit_not_found" as const };
      }
      await tx.document.create({
        data: {
          id: documentId,
          buildingId: board.buildingId,
          unitId: input.visibility === "unit" ? (input.unitId ?? null) : null,
          title: input.title,
          visibility: input.visibility,
          fileKey,
          fileSha256: input.sha256,
          mimeType: "application/pdf",
          sizeBytes: input.sizeBytes,
          uploadedById: board.userId,
        },
        select: { id: true },
      });
      return { ok: true as const, documentId, fileKey };
    });
  } catch (error) {
    // A concurrent upload of the same file won the partial unique index.
    if (dbErrorInfo(error).sqlState === SQLSTATE.uniqueViolation) {
      const winner = await withUser(board, (tx) =>
        tx.document.findFirst({
          where: { buildingId: board.buildingId, fileSha256: input.sha256, deletedAt: null },
          select: { id: true, title: true, createdAt: true },
        }),
      );
      if (winner) {
        return {
          ok: false,
          code: "duplicate",
          existing: {
            id: winner.id,
            title: winner.title,
            createdAt: winner.createdAt.toISOString(),
          },
        };
      }
    }
    throw error;
  }
}

/** The pending upload's key and declared size, for the confirm check. */
export async function getPendingUpload(
  board: BoardViewer,
  documentId: string,
): Promise<{ fileKey: string; sizeBytes: number } | null> {
  return withUser(board, (tx) =>
    tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, status: "uploading", deletedAt: null },
      select: { fileKey: true, sizeBytes: true },
    }),
  );
}

/**
 * Marks a checked upload `uploaded` and creates its first ingestion step;
 * the caller sends the queue message after this commits.
 */
export async function markUploaded(
  board: BoardViewer,
  documentId: string,
  runId: string,
): Promise<boolean> {
  return withUser(board, async (tx) => {
    const updated = await tx.document.updateMany({
      where: { id: documentId, buildingId: board.buildingId, status: "uploading", deletedAt: null },
      data: { status: "uploaded" },
    });
    if (updated.count === 0) return false;
    await tx.ingestStep.create({
      data: {
        documentId,
        buildingId: board.buildingId,
        contentVersion: 1,
        step: "text",
        runId,
      },
      select: { id: true },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: "document.upload",
      target: { type: "document", id: documentId },
    });
    return true;
  });
}

/** An upload that failed the confirm check (missing, not a PDF, wrong size). */
export async function rejectUpload(
  board: BoardViewer,
  documentId: string,
  code: "file_missing" | "not_pdf" | "size_mismatch",
): Promise<void> {
  await withUser(board, (tx) =>
    tx.document.updateMany({
      where: { id: documentId, buildingId: board.buildingId, status: "uploading" },
      data: { status: "failed", processingError: code },
    }),
  );
}

// ─── Board actions ─────────────────────────────────────────────────────────

export type ChangeResult =
  { ok: true } | { ok: false; code: "not_found" | "not_ready" | "unit_not_found" };

export async function setVisibility(
  board: BoardViewer,
  documentId: string,
  visibility: Visibility,
  unitId: string | null,
): Promise<ChangeResult> {
  return withUser(board, async (tx) => {
    if (unitId) {
      const unit = await tx.unit.findFirst({
        where: { id: unitId, buildingId: board.buildingId },
        select: { id: true },
      });
      if (!unit) return { ok: false, code: "unit_not_found" };
    }
    const updated = await tx.document.updateMany({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      data: { visibility, unitId: visibility === "unit" ? unitId : null },
    });
    if (updated.count === 0) return { ok: false, code: "not_found" };
    await audit(tx, {
      buildingId: board.buildingId,
      action: "document.visibility",
      target: { type: "document", id: documentId },
      metadata: { visibility },
    });
    return { ok: true };
  });
}

/**
 * Publishes or withdraws a document. Only a processed document (review or
 * ready) can be published (CHECK documents_published_chk); the trigger
 * carries the change to its pages and chunks in this transaction.
 */
export async function setPublished(
  board: BoardViewer,
  documentId: string,
  published: boolean,
): Promise<ChangeResult & { audience?: number }> {
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: { status: true, visibility: true },
    });
    if (!document) return { ok: false, code: "not_found" };
    if (published && document.status !== "review" && document.status !== "ready") {
      return { ok: false, code: "not_ready" };
    }
    await tx.document.update({ where: { id: documentId }, data: { published } });
    await audit(tx, {
      buildingId: board.buildingId,
      action: published ? "document.publish" : "document.unpublish",
      target: { type: "document", id: documentId },
    });
    const audience =
      document.visibility === "owners"
        ? await tx.unit.count({ where: { buildingId: board.buildingId } })
        : document.visibility === "unit"
          ? 1
          : 0;
    return { ok: true, audience };
  });
}

export type RetryResult =
  | { ok: true; step: IngestStepName; contentVersion: number; uploaderId: string }
  | { ok: false; code: "not_found" | "not_failed" };

/**
 * Re-runs a failed document from its first unfinished step (the retry
 * button). Steps go back to `pending` with fresh attempts; the caller sends
 * the message. The step runs as the uploader, like the original.
 */
export async function retryDocument(
  board: BoardViewer,
  documentId: string,
  runId: string,
): Promise<RetryResult> {
  return withUser(board, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, buildingId: board.buildingId, deletedAt: null },
      select: { status: true, contentVersion: true, uploadedById: true },
    });
    if (!document || !document.uploadedById) return { ok: false, code: "not_found" };
    if (document.status !== "failed") return { ok: false, code: "not_failed" };
    const steps = await tx.ingestStep.findMany({
      where: { documentId, contentVersion: document.contentVersion },
      select: { id: true, step: true, status: true },
    });
    const finished = (name: IngestStepName) => {
      const status = steps.find((s) => s.step === name)?.status;
      return status === "done" || status === "skipped";
    };
    const next = INGEST_STEPS.find((name) => !finished(name));
    if (!next) return { ok: false, code: "not_failed" };
    const existing = steps.find((s) => s.step === next);
    if (existing) {
      await tx.ingestStep.update({
        where: { id: existing.id },
        data: { status: "pending", attempts: 0, runId, lastError: null, finishedAt: null },
      });
    } else {
      await tx.ingestStep.create({
        data: {
          documentId,
          buildingId: board.buildingId,
          contentVersion: document.contentVersion,
          step: next,
          runId,
        },
        select: { id: true },
      });
    }
    await tx.document.update({
      where: { id: documentId },
      data: { status: "uploaded", processingError: null },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: "document.retry",
      target: { type: "document", id: documentId },
      metadata: { step: next },
    });
    return {
      ok: true,
      step: next,
      contentVersion: document.contentVersion,
      uploaderId: document.uploadedById,
    };
  });
}
