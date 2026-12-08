import { DiagnosticProbe } from "@/server/queue/messages";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectUnlessAdmin, requestIdOf } from "@/server/platform/http";

/**
 * Operator check (M0.6, M0.9): enqueues a diagnostic probe that the same
 * Worker's queue() handler consumes. Driven by `pnpm check:queue`.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  const denied = await rejectUnlessAdmin(request, env.ADMIN_JOBS_TOKEN);
  if (denied) return denied;

  const probe = DiagnosticProbe.safeParse(await request.json().catch(() => null));
  if (!probe.success) return errorResponse("invalid");

  const requestId = requestIdOf(request);
  await env.INGEST_QUEUE.send({ v: 1, kind: "diagnostic", requestId, probe: probe.data });
  return Response.json(
    { ok: true, requestId, probe: probe.data.name },
    { status: 202, headers: { "Cache-Control": "no-store" } },
  );
}
