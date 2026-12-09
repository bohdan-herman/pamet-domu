import { runScheduledJobs } from "@/server/jobs/run";
import { getEnv } from "@/server/platform/env";
import { errorResponse, requestIdOf } from "@/server/platform/http";
import { isInternalRequest } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";

/** The cron tick, dispatched by scheduled() (internal only). */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  if (!(await isInternalRequest(request, env))) return errorResponse("not_found");
  const log = createLogger({ requestId: requestIdOf(request), route: "internal.jobs" });
  const enqueue = async (message: IngestMessage) => {
    await env.INGEST_QUEUE.send(message);
  };
  const result = await runScheduledJobs(enqueue, log);
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
