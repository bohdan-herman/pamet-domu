import "server-only";
import { findStaleSteps, releaseStaleReservations } from "@/server/dal/ingest";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";

const RECLAIM_BATCH = 25;

/**
 * The jobs of one cron tick (ADR 0011): release AI reservations a crashed
 * call never settled, and re-send ingestion steps that are stuck (a lost
 * message or a dead consumer). Each runs in job context under RLS.
 */
export async function runScheduledJobs(
  enqueue: (message: IngestMessage) => Promise<void>,
  log: Logger,
): Promise<{ released: number; reclaimed: number }> {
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
  log.info("jobs.done", { released, reclaimed: stale.length });
  return { released, reclaimed: stale.length };
}
