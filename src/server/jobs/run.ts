import "server-only";
import type { Logger } from "@/server/platform/logger";
import type { JobName } from "./plan";

/** One function per job; each answers how much it did (rows, copies, steps). */
export type JobRunners = Record<JobName, () => Promise<number>>;

export interface JobsOutcome {
  done: Partial<Record<JobName, number>>;
  failed: JobName[];
}

/**
 * Runs the named jobs one after another, each in its own job context
 * (the runners call the DAL's withJob). A failing job is logged and does
 * not stop the others; the caller reports the tick as failed.
 */
export async function runJobs(
  names: readonly JobName[],
  runners: JobRunners,
  log: Logger,
): Promise<JobsOutcome> {
  const outcome: JobsOutcome = { done: {}, failed: [] };
  for (const name of names) {
    try {
      outcome.done[name] = await runners[name]();
    } catch (error) {
      outcome.failed.push(name);
      log.error("job.failed", { job: name, error });
    }
  }
  log.info("jobs.done", { ...outcome.done, failed: outcome.failed });
  return outcome;
}
