import "server-only";
import { findStaleSteps, releaseStaleReservations } from "@/server/dal/ingest";
import { pollExtractionBatches, type BatchDeps } from "@/server/ingest/batch";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";

const RECLAIM_BATCH = 25;

/**
 * The jobs of one cron tick (ADR 0011): release AI reservations a crashed
 * call never settled, re-send ingestion steps that are stuck (a lost
 * message or a dead consumer), and poll extraction batches when the batch
 * path is on (M4.8). Each runs in job context under RLS. While the MCP
 * OAuth server is on, abandoned OAuth clients are pruned once an hour (M6).
 */
export async function runScheduledJobs(
  enqueue: (message: IngestMessage) => Promise<void>,
  log: Logger,
  batches: Omit<BatchDeps, "enqueue" | "log"> | null = null,
  pruneClients: (() => Promise<number>) | null = null,
): Promise<{ released: number; reclaimed: number; batched: number; pruned: number }> {
  const released = await releaseStaleReservations();
  const stale = await findStaleSteps(RECLAIM_BATCH);
  for (const step of stale) {
    await enqueue({
      v: 1,
      kind: "ingest",
      requestId: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      ...step,
    });
  }
  const batched = batches
    ? (await pollExtractionBatches({ ...batches, enqueue, log })).finished
    : 0;
  const pruned = pruneClients ? await pruneClients() : 0;
  log.info("jobs.done", { released, reclaimed: stale.length, batched, pruned });
  return { released, reclaimed: stale.length, batched, pruned };
}
