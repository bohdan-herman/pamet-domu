import "server-only";
import type { Dispatch } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";

/**
 * scheduled() handler. Production has one Cron Trigger (every 10 minutes);
 * the jobs run inside the app through internal dispatch (ADR 0011): stale
 * AI reservations and stuck ingestion steps every run. Batch polling (M4)
 * and the demo purge (M7) join them.
 */
export async function handleScheduled(
  controller: ScheduledController,
  dispatch: Dispatch,
): Promise<void> {
  const requestId = crypto.randomUUID();
  const log = createLogger({ cron: controller.cron, requestId });
  const scheduledTime = new Date(controller.scheduledTime).toISOString();
  const response = await dispatch("/api/internal/jobs", { scheduledTime }, requestId);
  if (!response.ok) {
    log.error("scheduled.failed", { status: response.status });
    // Throwing marks the invocation failed in Workers observability.
    throw new Error(`Scheduled jobs failed with ${response.status}`);
  }
  log.info("scheduled.tick", { scheduledTime });
}
