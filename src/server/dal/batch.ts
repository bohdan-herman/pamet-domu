import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { PURPOSE_SETTINGS } from "@/server/ai/models";
import { EXTRACT_PROMPT_VERSION } from "@/server/ai/prompts/extract.v1";
import type { BudgetLimits } from "@/server/ai/structured";
import type { VerifiedField } from "@/server/ai/verify";
import { withJob, withUser, type Viewer } from "@/server/db/rls";
import type { IngestStepName } from "@/server/queue/messages";
import { reserveAiCall } from "./ai-calls";
import { completeStep, type StepRef } from "./ingest";

/**
 * The Message Batches path of pass 1 (M4.8, ADR 0008): a large upload's
 * extraction is reserved and queued here, submitted and polled by the cron
 * (keyed by ai_calls.id as the request's custom_id), and completed as the
 * uploader, under RLS, like a direct extraction.
 */

/** Documents of the building still in the pipeline (the batch threshold counts them). */
export async function countExtractingDocuments(
  viewer: Viewer,
  buildingId: string,
): Promise<number> {
  return withUser(viewer, (tx) =>
    tx.document.count({
      where: { buildingId, deletedAt: null, status: { in: ["uploaded", "processing"] } },
    }),
  );
}

export type QueueResult = { ok: true } | { ok: false; code: "over_budget" };

/** Reserves half the direct estimate (batch price) and queues the item; the extract step is done. */
export async function queueBatchItem(
  viewer: Viewer,
  stepId: string,
  ref: StepRef & { buildingId: string },
  options: { model: string; limits: BudgetLimits },
): Promise<QueueResult> {
  const reservation = await reserveAiCall(viewer, {
    buildingId: ref.buildingId,
    purpose: "extract",
    model: options.model,
    promptVersion: EXTRACT_PROMPT_VERSION,
    estimateMicroUsd: Math.ceil(PURPOSE_SETTINGS.extract.estimateMicroUsd / 2),
    idempotencyKey: `extract:${ref.documentId}:v${ref.contentVersion}:batch`,
    buildingMonthLimitMicroUsd: options.limits.buildingMonthMicroUsd,
    globalMonthLimitMicroUsd: options.limits.globalMonthMicroUsd,
  });
  if (!reservation.ok) return { ok: false, code: "over_budget" };
  await withUser(viewer, async (tx) => {
    await tx.batchItem.createMany({
      data: {
        buildingId: ref.buildingId,
        documentId: ref.documentId,
        contentVersion: ref.contentVersion,
        aiCallId: reservation.callId,
        actorUserId: viewer.userId,
      },
      skipDuplicates: true,
    });
    await completeStep(tx, stepId, null);
  });
  return { ok: true };
}

export interface DueBatchItem {
  id: string;
  buildingId: string;
  documentId: string;
  contentVersion: number;
  aiCallId: string;
  actorUserId: string;
  batchId: string | null;
  status: "queued" | "submitted";
}

/** Queued and submitted items of live documents, oldest first (job context). */
export async function batchItemsDue(limit: number): Promise<DueBatchItem[]> {
  const rows = await withJob(
    "poll_batches",
    (tx) => tx.$queryRaw<
      {
        id: string;
        building_id: string;
        document_id: string;
        content_version: number;
        ai_call_id: string;
        actor_user_id: string;
        batch_id: string | null;
        status: string;
      }[]
    >`select id, building_id, document_id, content_version, ai_call_id, actor_user_id,
             batch_id, status::text from app.batch_items_due(${limit})`,
  );
  return rows.flatMap((row) =>
    row.status === "queued" || row.status === "submitted"
      ? [
          {
            id: row.id,
            buildingId: row.building_id,
            documentId: row.document_id,
            contentVersion: row.content_version,
            aiCallId: row.ai_call_id,
            actorUserId: row.actor_user_id,
            batchId: row.batch_id,
            status: row.status,
          },
        ]
      : [],
  );
}

export async function markSubmitted(item: DueBatchItem, batchId: string): Promise<void> {
  await withUser({ userId: item.actorUserId }, (tx) =>
    tx.batchItem.updateMany({
      where: { id: item.id, status: "queued" },
      data: { status: "submitted", batchId },
    }),
  );
}

/**
 * Stores a batch result like saveExtraction does, queues the next step
 * (pending, so the reclaim job re-sends it if our message is lost) and
 * closes the item, in one transaction.
 */
export async function completeBatchItem(
  item: DueBatchItem,
  input: { fields: VerifiedField[]; failure: string | null },
  next: { step: IngestStepName; runId: string },
): Promise<void> {
  await withUser({ userId: item.actorUserId }, async (tx) => {
    await tx.extractedField.deleteMany({
      where: { documentId: item.documentId, reviewStatus: "pending" },
    });
    if (input.fields.length > 0) {
      await tx.extractedField.createMany({
        data: input.fields.map((field, ordinal) => ({
          documentId: item.documentId,
          buildingId: item.buildingId,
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
          aiCallId: item.aiCallId,
        })),
        skipDuplicates: true,
      });
    }
    await tx.ingestStep.updateMany({
      where: { documentId: item.documentId, contentVersion: item.contentVersion, step: "extract" },
      data: { lastError: input.failure },
    });
    await tx.ingestStep.createMany({
      data: {
        documentId: item.documentId,
        buildingId: item.buildingId,
        contentVersion: item.contentVersion,
        step: next.step,
        runId: next.runId,
      },
      skipDuplicates: true,
    });
    await tx.batchItem.update({ where: { id: item.id }, data: { status: "done" } });
  });
}

/** A failed batch request fails the document; its retry re-runs extraction. */
export async function failBatchItem(item: DueBatchItem, code: string): Promise<void> {
  await withUser({ userId: item.actorUserId }, async (tx) => {
    await tx.batchItem.update({
      where: { id: item.id },
      data: { status: "failed", lastError: code },
    });
    await tx.ingestStep.updateMany({
      where: { documentId: item.documentId, contentVersion: item.contentVersion, step: "extract" },
      data: { status: "failed", lastError: code, finishedAt: new Date() },
    });
    await tx.document.update({
      where: { id: item.documentId },
      data: { status: "failed", processingError: code },
    });
  });
}
