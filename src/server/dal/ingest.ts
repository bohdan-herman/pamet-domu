import "server-only";
import type { Tx } from "@/server/db/context";
import { withJob, withUser, type Viewer } from "@/server/db/rls";
import type { Chunk, PageText } from "@/server/ingest/chunker";
import { IngestStepName } from "@/server/queue/messages";
import type { Classification } from "@/server/ai/prompts/classify.v1";

/** A step running longer than this is presumed dead and may be claimed again. */
export const STEP_LEASE_MINUTES = 15;
export const MAX_STEP_ATTEMPTS = 5;

export interface StepRef {
  documentId: string;
  contentVersion: number;
  step: IngestStepName;
}

export type ClaimResult =
  | {
      claimed: true;
      stepId: string;
      attempts: number;
      buildingId: string;
      /** A visitor's demo copy: no live Claude work (security review M1). */
      demoCopy: boolean;
    }
  | { claimed: false; reason: "gone" | "done_or_busy" | "exhausted" };

/**
 * Claims one step of one document version (architecture § 7.1): the row is
 * inserted or moved pending → running in one statement, so of two
 * deliveries of the same message exactly one does the work. A `running`
 * step past its lease is claimable again; `done`, `failed` and `skipped`
 * never are (a retry resets them explicitly).
 */
export async function claimStep(viewer: Viewer, ref: StepRef, runId: string): Promise<ClaimResult> {
  return withUser(viewer, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: ref.documentId, contentVersion: ref.contentVersion, deletedAt: null },
      select: { buildingId: true, building: { select: { demoCopy: { select: { id: true } } } } },
    });
    if (!document) return { claimed: false, reason: "gone" };

    const rows = await tx.$queryRaw<{ id: string; attempts: number }[]>`
      insert into public.ingest_steps
        (document_id, building_id, content_version, step, status, attempts, run_id, started_at)
      values (${ref.documentId}::uuid, ${document.buildingId}::uuid, ${ref.contentVersion},
              ${ref.step}::public.ingest_step_kind, 'running', 1, ${runId}::uuid, now())
      on conflict (document_id, content_version, step) do update
        set status = 'running', attempts = ingest_steps.attempts + 1,
            run_id = excluded.run_id, started_at = now(), finished_at = null
      where ingest_steps.status = 'pending'
         or (ingest_steps.status = 'running'
             and ingest_steps.started_at < now() - make_interval(mins => ${STEP_LEASE_MINUTES}))
      returning id, attempts`;
    const row = rows[0];
    if (!row) return { claimed: false, reason: "done_or_busy" };
    if (row.attempts > MAX_STEP_ATTEMPTS) {
      await failInTx(tx, row.id, ref.documentId, "attempts_exhausted");
      return { claimed: false, reason: "exhausted" };
    }
    await tx.document.updateMany({
      where: { id: ref.documentId, status: { in: ["uploaded", "processing"] } },
      data: { status: "processing" },
    });
    return {
      claimed: true,
      stepId: row.id,
      attempts: row.attempts,
      buildingId: document.buildingId,
      demoCopy: document.building.demoCopy !== null,
    };
  });
}

/**
 * Marks a step done and queues the next one in the caller's transaction.
 * `note` keeps an error code on a step that finished without its result
 * (extraction that produced nothing: the review screen offers a retry).
 */
export async function completeStep(
  tx: Tx,
  stepId: string,
  next: (StepRef & { buildingId: string; runId: string }) | null,
  note: string | null = null,
): Promise<void> {
  await tx.ingestStep.update({
    where: { id: stepId },
    data: { status: "done", finishedAt: new Date(), lastError: note },
  });
  if (next) {
    // A re-run (retry of extraction) finds the next step already finished:
    // it starts again with a fresh run id. A running one is left alone.
    await tx.$executeRaw`
      insert into public.ingest_steps (document_id, building_id, content_version, step, run_id)
      values (${next.documentId}::uuid, ${next.buildingId}::uuid, ${next.contentVersion},
              ${next.step}::public.ingest_step_kind, ${next.runId}::uuid)
      on conflict (document_id, content_version, step) do update
        set status = 'pending', attempts = 0, run_id = excluded.run_id, last_error = null,
            started_at = null, finished_at = null
      where ingest_steps.status <> 'running'`;
  }
}

async function failInTx(tx: Tx, stepId: string, documentId: string, code: string): Promise<void> {
  await tx.ingestStep.update({
    where: { id: stepId },
    data: { status: "failed", finishedAt: new Date(), lastError: code },
  });
  await tx.document.update({
    where: { id: documentId },
    data: { status: "failed", processingError: code },
  });
}

/** A permanent failure: the document shows `failed` with a retry button. */
export async function failStep(
  viewer: Viewer,
  stepId: string,
  documentId: string,
  code: string,
): Promise<void> {
  await withUser(viewer, (tx) => failInTx(tx, stepId, documentId, code));
}

/** A transient failure: back to pending, for the queue retry or the reclaim job. */
export async function releaseStep(viewer: Viewer, stepId: string, code: string): Promise<void> {
  await withUser(viewer, (tx) =>
    tx.ingestStep.update({ where: { id: stepId }, data: { status: "pending", lastError: code } }),
  );
}

// ─── text ──────────────────────────────────────────────────────────────────

export interface SourceFile {
  buildingId: string;
  fileKey: string;
  fileSha256: string;
  sizeBytes: number;
}

export async function loadSourceFile(
  viewer: Viewer,
  documentId: string,
): Promise<SourceFile | null> {
  return withUser(viewer, (tx) =>
    tx.document.findFirst({
      where: { id: documentId, deletedAt: null },
      select: { buildingId: true, fileKey: true, fileSha256: true, sizeBytes: true },
    }),
  );
}

export interface TextLayer {
  pages: (PageText & { source: "pdf_text" | "ai_transcription" })[];
  suspicious: boolean;
}

/** Stores the pages (replacing an earlier attempt's) and queues `classify`. */
export async function saveTextLayer(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string; runId: string },
  layer: TextLayer,
): Promise<void> {
  const sources = new Set(layer.pages.map((page) => page.source));
  const textSource = sources.size > 1 ? "mixed" : (layer.pages[0]?.source ?? "pdf_text");
  await withUser(viewer, async (tx) => {
    const document = await tx.document.findUniqueOrThrow({
      where: { id: ref.documentId },
      select: { visibility: true, unitId: true, published: true },
    });
    await tx.documentPage.deleteMany({ where: { documentId: ref.documentId } });
    // building, visibility, unit and publication are overwritten from the
    // document by a trigger (TB2 T); they are passed only to satisfy types.
    await tx.documentPage.createMany({
      data: layer.pages.map((page) => ({
        documentId: ref.documentId,
        buildingId: ref.buildingId,
        visibility: document.visibility,
        unitId: document.unitId,
        published: document.published,
        pageNo: page.pageNo,
        text: page.text,
        textSource: page.source,
        charCount: page.text.length,
      })),
    });
    await tx.document.update({
      where: { id: ref.documentId },
      data: {
        pageCount: layer.pages.length,
        textSource,
        suspiciousContent: layer.suspicious,
      },
    });
    await completeStep(tx, stepId, { ...ref, step: "classify" });
  });
}

// ─── classify ──────────────────────────────────────────────────────────────

export async function loadPages(
  viewer: Viewer,
  documentId: string,
  firstPages?: number,
): Promise<PageText[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.documentPage.findMany({
      where: { documentId, ...(firstPages ? { pageNo: { lte: firstPages } } : {}) },
      select: { pageNo: true, text: true },
      orderBy: { pageNo: "asc" },
    }),
  );
  return rows;
}

/** Applies the classification; the title the board typed is kept. */
export async function saveClassification(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string; runId: string },
  result: Classification,
): Promise<void> {
  await withUser(viewer, async (tx) => {
    await tx.document.update({
      where: { id: ref.documentId },
      data: {
        docType: result.docType,
        language: result.language,
        documentDate: result.documentDate ? new Date(`${result.documentDate}T00:00:00Z`) : null,
      },
    });
    await completeStep(tx, stepId, { ...ref, step: "chunk_embed" });
  });
}

// ─── chunk_embed ───────────────────────────────────────────────────────────

export interface EmbeddedChunk extends Chunk {
  contentHash: string;
  embedding: string; // pgvector literal
}

/**
 * Replaces the document's chunks in one statement (unnest; a few hundred
 * rows at most) and queues extraction (M4).
 */
export async function saveChunks(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string; runId: string },
  chunks: EmbeddedChunk[],
): Promise<void> {
  await withUser(viewer, async (tx) => {
    const document = await tx.document.findUniqueOrThrow({
      where: { id: ref.documentId },
      select: { visibility: true, published: true },
    });
    await tx.chunk.deleteMany({ where: { documentId: ref.documentId } });
    if (chunks.length > 0) {
      const column = <K extends keyof EmbeddedChunk>(key: K) => chunks.map((chunk) => chunk[key]);
      await tx.$executeRaw`
        insert into public.chunks
          (document_id, building_id, visibility, published, ordinal, page_from, page_to,
           char_start, char_end, heading, text, token_count, content_hash, embedding)
        select ${ref.documentId}::uuid, ${ref.buildingId}::uuid,
               ${document.visibility}::public.visibility, ${document.published},
               t.ordinal, t.page_from, t.page_to, t.char_start, t.char_end, t.heading, t.text,
               t.token_count, t.content_hash, t.embedding::halfvec(1024)
          from unnest(${column("ordinal")}::int[], ${column("pageFrom")}::int[],
                      ${column("pageTo")}::int[], ${column("charStart")}::int[],
                      ${column("charEnd")}::int[], ${column("heading")}::text[],
                      ${column("text")}::text[], ${column("tokenCount")}::int[],
                      ${column("contentHash")}::text[], ${column("embedding")}::text[])
            as t(ordinal, page_from, page_to, char_start, char_end, heading, text,
                 token_count, content_hash, embedding)`;
    }
    await completeStep(tx, stepId, { ...ref, step: "extract" });
  });
}

// ─── jobs ──────────────────────────────────────────────────────────────────

export interface StaleStep {
  documentId: string;
  buildingId: string;
  contentVersion: number;
  step: IngestStepName;
  actorUserId: string;
}

/** Steps whose message was lost or whose consumer died (reclaim job). */
export async function findStaleSteps(limit: number): Promise<StaleStep[]> {
  const rows = await withJob(
    "reclaim_ingest",
    (tx) =>
      tx.$queryRaw<
        {
          document_id: string;
          building_id: string;
          content_version: number;
          step: string;
          actor_user_id: string;
        }[]
      >`select document_id, building_id, content_version, step::text, actor_user_id
        from app.stale_ingest_steps(interval '10 minutes',
               make_interval(mins => ${STEP_LEASE_MINUTES}), ${MAX_STEP_ATTEMPTS}, ${limit})`,
  );
  return rows.flatMap((row) => {
    const step = IngestStepName.safeParse(row.step);
    return step.success
      ? [
          {
            documentId: row.document_id,
            buildingId: row.building_id,
            contentVersion: row.content_version,
            step: step.data,
            actorUserId: row.actor_user_id,
          },
        ]
      : [];
  });
}

/** Releases AI budget reservations that a crashed call never settled. */
export async function releaseStaleReservations(): Promise<number> {
  const rows = await withJob(
    "release_reservations",
    (tx) =>
      tx.$queryRaw<
        { n: number }[]
      >`select app.release_stale_ai_reservations(interval '15 minutes') as n`,
  );
  return rows[0]?.n ?? 0;
}
