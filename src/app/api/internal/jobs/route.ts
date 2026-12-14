import { runScheduledJobs } from "@/server/jobs/run";
import { createClaude } from "@/server/ai/client";
import { claudeConfig, getEnv } from "@/server/platform/env";
import { errorResponse, requestIdOf } from "@/server/platform/http";
import { isInternalRequest } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";
import type { IngestMessage } from "@/server/queue/messages";

/** Batch create, retrieve and results calls of one tick. */
const BATCH_TIMEOUT_MS = 30_000;

/** The cron tick, dispatched by scheduled() (internal only). */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  if (!(await isInternalRequest(request, env))) return errorResponse("not_found");
  const log = createLogger({ requestId: requestIdOf(request), route: "internal.jobs" });
  const enqueue = async (message: IngestMessage) => {
    await env.INGEST_QUEUE.send(message);
  };
  const claude = env.AI_EXTRACT_BATCH === "on" ? claudeConfig(env) : null;
  const batches = claude
    ? { claude: createClaude(claude, BATCH_TIMEOUT_MS), model: env.AI_MODEL_EXTRACT, recheck: true }
    : null;
  const result = await runScheduledJobs(enqueue, log, batches);
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
