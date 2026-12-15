import "server-only";
import { z } from "zod";

/** Every maintenance job the one Cron Trigger dispatches (ADR 0011). */
export const JOB_NAMES = [
  "release_reservations",
  "poll_batches",
  "reclaim_steps",
  "purge_demo",
  "prune_oauth_clients",
  "purge_retention",
] as const;
export type JobName = (typeof JOB_NAMES)[number];
export const JobNameSchema = z.enum(JOB_NAMES);

/** The trigger fires every 10 minutes; the first tick of a period runs its jobs. */
const TICK_MINUTES = 10;
const RETENTION_HOUR_UTC = 3;

/**
 * Which jobs a tick runs, by its scheduled time (UTC), as ADR 0011 and
 * architecture § 9.3 set them: every tick releases stale AI reservations
 * and polls extraction batches; the first tick of each hour also purges
 * expired demo copies, re-sends stuck ingestion steps and prunes unused
 * OAuth clients; the first tick after 03:00 UTC purges old ledger rows.
 */
export function dueJobs(at: Date): JobName[] {
  const jobs: JobName[] = ["release_reservations", "poll_batches"];
  const firstOfHour = at.getUTCMinutes() < TICK_MINUTES;
  if (firstOfHour) jobs.push("reclaim_steps", "purge_demo", "prune_oauth_clients");
  if (firstOfHour && at.getUTCHours() === RETENTION_HOUR_UTC) jobs.push("purge_retention");
  return jobs;
}
