import { pipelineDeps } from "@/server/ingest/deps";
import { runIngestStep } from "@/server/ingest/pipeline";
import { getEnv } from "@/server/platform/env";
import { errorResponse, requestIdOf } from "@/server/platform/http";
import { isInternalRequest } from "@/server/platform/internal";
import { createLogger } from "@/server/platform/logger";
import { IngestMessage } from "@/server/queue/messages";

/**
 * One ingestion step, dispatched by the queue consumer (internal only).
 * 200 = done, skipped or failed for good (ack); 503 = retry later.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  if (!(await isInternalRequest(request, env))) return errorResponse("not_found");
  const message = IngestMessage.safeParse(await request.json().catch(() => null));
  if (!message.success) return errorResponse("invalid");

  const log = createLogger({ requestId: requestIdOf(request), route: "internal.ingest" });
  const outcome = await runIngestStep(message.data, pipelineDeps(env, log));
  if (outcome === "retry") return errorResponse("unavailable");
  return Response.json({ ok: true, outcome }, { headers: { "Cache-Control": "no-store" } });
}
