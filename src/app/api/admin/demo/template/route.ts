import { z } from "zod";
import { finalizeTemplate, queueTemplateIngestion } from "@/server/demo/template";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectUnlessAdmin } from "@/server/platform/http";
import { withinLimit } from "@/server/platform/ratelimit";

const Body = z.object({
  action: z.enum(["ingest", "finalize"]),
  /** Template documents `finalize` leaves in review (design review M-11). */
  keepInReview: z.array(z.uuid()).max(20).default([]),
});

/**
 * Operator steps of `pnpm seed:demo` (M7.1, docs/infra/cloudflare.md):
 * `ingest` queues the template's pending ingestion steps on this Worker's
 * queue; `finalize` confirms the verified fields of every processed
 * template document. Bearer ADMIN_JOBS_TOKEN (404 without it), RL_ADMIN;
 * 404 when no template is seeded.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  const denied = await rejectUnlessAdmin(request, env.ADMIN_JOBS_TOKEN);
  if (denied) return denied;
  if (!(await withinLimit(env.RL_ADMIN, "admin"))) return errorResponse("rate_limited");
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return errorResponse("invalid");

  const result =
    body.data.action === "ingest"
      ? await queueTemplateIngestion(async (message) => {
          await env.INGEST_QUEUE.send(message);
        }).then((queued) => (queued === null ? null : { queued }))
      : await finalizeTemplate(body.data.keepInReview);
  if (!result) return errorResponse("not_found");
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
