import { z } from "zod";
import { contextSeenBy } from "@/server/dal/diagnostics";
import { appDatabase, getEnv } from "@/server/platform/env";
import { errorResponse, rejectUnlessAdmin } from "@/server/platform/http";

const Body = z.object({ userId: z.uuid() });

/**
 * Operator check (M0.5, ADR 0004 T4/T12): runs one signed-context transaction
 * for the given user id and reports what Postgres saw. Driven by
 * `pnpm check:context-isolation` with 200 parallel calls for two users.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  const denied = await rejectUnlessAdmin(request, env.ADMIN_JOBS_TOKEN);
  if (denied) return denied;

  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return errorResponse("invalid");

  const seen = await contextSeenBy({ userId: body.data.userId });
  return Response.json(
    { ok: true, userId: body.data.userId, via: appDatabase(env).via, ...seen },
    { headers: { "Cache-Control": "no-store" } },
  );
}
