import { z } from "zod";
import { dueJobs } from "@/server/jobs/plan";
import { runJobs } from "@/server/jobs/run";
import { jobRunners } from "@/server/jobs/runners";
import { getEnv } from "@/server/platform/env";
import { errorResponse, requestIdOf } from "@/server/platform/http";
import { isInternalRequest } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";

const Tick = z.object({ scheduledTime: z.iso.datetime() });

/**
 * The cron tick, dispatched by scheduled() (internal only): the jobs due at
 * the tick's scheduled time (ADR 0011). 500 when a job failed, so the
 * invocation shows as failed in Workers observability.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  if (!(await isInternalRequest(request, env))) return errorResponse("not_found");
  const tick = Tick.safeParse(await request.json().catch(() => null));
  if (!tick.success) return errorResponse("invalid");

  const log = createLogger({ requestId: requestIdOf(request), route: "internal.jobs" });
  const jobs = dueJobs(new Date(tick.data.scheduledTime));
  const outcome = await runJobs(jobs, jobRunners(env, log), log);
  return Response.json(
    { ok: outcome.failed.length === 0, ...outcome },
    { status: outcome.failed.length === 0 ? 200 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
