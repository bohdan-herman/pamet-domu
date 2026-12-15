import { z } from "zod";
import { JOB_NAMES, JobNameSchema } from "@/server/jobs/plan";
import { runJobs } from "@/server/jobs/run";
import { jobRunners } from "@/server/jobs/runners";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectUnlessAdmin, requestIdOf } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";
import { withinLimit } from "@/server/platform/ratelimit";

const Body = z.object({ jobs: z.array(JobNameSchema).min(1).max(JOB_NAMES.length).optional() });

/**
 * The scheduled jobs on demand (ADR 0011): preview has no Cron Trigger
 * (the account's five are shared), so CI and the operator run them here.
 * Bearer ADMIN_JOBS_TOKEN (404 without it), RL_ADMIN; all jobs unless the
 * body names some.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  const denied = await rejectUnlessAdmin(request, env.ADMIN_JOBS_TOKEN);
  if (denied) return denied;
  if (!(await withinLimit(env.RL_ADMIN, "admin"))) return errorResponse("rate_limited");
  const body = Body.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return errorResponse("invalid");

  const log = createLogger({ requestId: requestIdOf(request), route: "admin.jobs" });
  const outcome = await runJobs(body.data.jobs ?? JOB_NAMES, jobRunners(env, log), log);
  return Response.json(
    { ok: outcome.failed.length === 0, ...outcome },
    { status: outcome.failed.length === 0 ? 200 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
