import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { FAMILY_OF } from "@/lib/extraction";
import { extractParams, readExtractResponse } from "@/server/ai/extract";
import { callCostMicroUsd } from "@/server/ai/models";
import { flattenFields } from "@/server/ai/schemas/extraction";
import { verifyFields } from "@/server/ai/verify";
import { releaseAiCall, settleAiCall } from "@/server/dal/ai-calls";
import {
  batchItemsDue,
  completeBatchItem,
  failBatchItem,
  markSubmitted,
  type DueBatchItem,
} from "@/server/dal/batch";
import { loadExtractionInput } from "@/server/dal/extraction";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";

const POLL_LIMIT = 100;

export interface BatchDeps {
  claude: Anthropic;
  model: string;
  /** True when pass 2 can run (Claude extractor); else straight to derive. */
  recheck: boolean;
  enqueue: (message: IngestMessage) => Promise<void>;
  log: Logger;
}

/**
 * One cron tick of the Message Batches path (M4.8, architecture § 9.3):
 * submit queued items as one batch (no `fallbacks`: the Batches API
 * rejects it), then read every ended batch. Results come in any order and
 * are matched by custom_id = ai_calls.id; each is settled at the batch
 * price (50 %), verified like a direct extraction and continued with the
 * next ingestion step. Everything runs as the item's uploader.
 */
export async function pollExtractionBatches(
  deps: BatchDeps,
): Promise<{ submitted: number; finished: number }> {
  const items = await batchItemsDue(POLL_LIMIT);
  const submitted = await submitQueued(
    deps,
    items.filter((item) => item.status === "queued"),
  );
  let finished = 0;
  const byBatch = new Map<string, DueBatchItem[]>();
  for (const item of items) {
    if (item.status === "submitted" && item.batchId) {
      byBatch.set(item.batchId, [...(byBatch.get(item.batchId) ?? []), item]);
    }
  }
  for (const [batchId, batchItems] of byBatch) {
    finished += await readBatch(deps, batchId, batchItems);
  }
  deps.log.info("batches.poll", { submitted, finished });
  return { submitted, finished };
}

async function submitQueued(deps: BatchDeps, queued: DueBatchItem[]): Promise<number> {
  const requests: Anthropic.Messages.Batches.BatchCreateParams.Request[] = [];
  const ready: DueBatchItem[] = [];
  for (const item of queued) {
    const input = await loadExtractionInput({ userId: item.actorUserId }, item.documentId);
    const family = input ? FAMILY_OF[input.docType] : undefined;
    if (!input || !family) {
      await releaseAiCall({ userId: item.actorUserId }, item.aiCallId);
      await failBatchItem(item, "batch_not_extractable");
      continue;
    }
    requests.push({
      custom_id: item.aiCallId,
      params: extractParams(deps.model, { family, pages: input.pages }),
    });
    ready.push(item);
  }
  if (requests.length === 0) return 0;
  const batch = await deps.claude.messages.batches.create({ requests });
  for (const item of ready) await markSubmitted(item, batch.id);
  return ready.length;
}

async function readBatch(deps: BatchDeps, batchId: string, items: DueBatchItem[]): Promise<number> {
  const batch = await deps.claude.messages.batches.retrieve(batchId);
  if (batch.processing_status !== "ended") return 0;
  const byCustomId = new Map(items.map((item) => [item.aiCallId, item]));
  let finished = 0;
  for await (const entry of await deps.claude.messages.batches.results(batchId)) {
    const item = byCustomId.get(entry.custom_id);
    if (!item) continue;
    byCustomId.delete(entry.custom_id);
    const actor = { userId: item.actorUserId };
    if (entry.result.type !== "succeeded") {
      await releaseAiCall(actor, item.aiCallId);
      await failBatchItem(item, `batch_${entry.result.type}`);
      deps.log.warn("batches.item_failed", { result: entry.result.type });
      continue;
    }
    const message = entry.result.message;
    const { usage, costMicroUsd } = callCostMicroUsd(message.model, message.usage);
    await settleAiCall(actor, item.aiCallId, {
      ...usage,
      costMicroUsd: Math.ceil(costMicroUsd / 2),
      latencyMs: 0,
      stopReason: message.stop_reason,
      refusalCategory: message.stop_reason === "refusal" ? "unspecified" : null,
    });
    const input = await loadExtractionInput(actor, item.documentId);
    const family = input ? FAMILY_OF[input.docType] : undefined;
    const read = family ? readExtractResponse(family, message) : null;
    const fields = input && read?.ok ? verifyFields(flattenFields(read.output), input.pages) : [];
    const unverified = fields.some((field) => field.verification === "unverified");
    const next = unverified && deps.recheck ? "recheck" : "derive";
    const runId = crypto.randomUUID();
    await completeBatchItem(
      item,
      { fields, failure: read?.ok ? null : `extract_${read?.reason ?? "invalid_output"}` },
      { step: next, runId },
    );
    await deps.enqueue({
      v: 1,
      kind: "ingest",
      requestId: crypto.randomUUID(),
      documentId: item.documentId,
      buildingId: item.buildingId,
      actorUserId: item.actorUserId,
      contentVersion: item.contentVersion,
      step: next,
      runId,
    });
    finished++;
  }
  // An ended batch without a result for an item: the request was lost.
  for (const item of byCustomId.values()) {
    await releaseAiCall({ userId: item.actorUserId }, item.aiCallId);
    await failBatchItem(item, "batch_missing_result");
  }
  return finished;
}
