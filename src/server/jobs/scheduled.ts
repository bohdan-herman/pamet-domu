import "server-only";
import { createLogger } from "@/server/platform/logger";

/**
 * scheduled() handler. Production gets one Cron Trigger; the jobs it
 * dispatches arrive with their milestones (ADR 0011: batch polling M4, demo
 * purge M7). Until then it only records the tick.
 */
export async function handleScheduled(controller: ScheduledController): Promise<void> {
  createLogger({ cron: controller.cron }).info("scheduled.tick", {
    scheduledTime: new Date(controller.scheduledTime).toISOString(),
  });
}
