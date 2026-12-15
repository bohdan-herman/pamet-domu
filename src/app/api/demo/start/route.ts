import { after } from "next/server";
import { DemoStartBody } from "@/features/demo/schemas";
import { getAuth } from "@/server/auth/session";
import { cloneDemoBuilding, loadDemoTemplate } from "@/server/dal/demo";
import { createPersonaUsers, deletePersonaUsers } from "@/server/demo/accounts";
import { startDemo } from "@/server/demo/start";
import { jobRunners } from "@/server/jobs/runners";
import { demoConfig, getEnv, turnstileConfig } from "@/server/platform/env";
import { errorResponse, rejectCrossSiteJson, requestIdOf } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";
import { verifyTurnstile } from "@/server/platform/turnstile";

const MAX_BODY_BYTES = 4096;

/**
 * POST /api/demo/start — a private copy of the demo building (US-17, M7.2,
 * AC14). Same origin and JSON only → RL_DEMO per client IP → Turnstile →
 * persona users, clone, and the visitor's session as Jana. Answers the
 * persona picker's URL; the session cookie comes with it. Copies recycled
 * to keep the cap are purged after the response.
 */
export async function POST(request: Request): Promise<Response> {
  const env = getEnv();
  const demo = demoConfig(env);
  if (!demo.enabled) return errorResponse("not_found");
  const crossSite = rejectCrossSiteJson(request);
  if (crossSite) return crossSite;
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return errorResponse("payload_too_large");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return errorResponse("invalid");
  }
  const body = DemoStartBody.safeParse(json);
  if (!body.success) return errorResponse("invalid");

  const ip = clientIp(request.headers);
  if (!(await withinLimit(env.RL_DEMO, `demo:${ip}`))) return errorResponse("rate_limited");
  const human = await verifyTurnstile(turnstileConfig(env), {
    token: body.data.turnstileToken,
    action: "demo",
    remoteIp: ip,
  });
  if (!human) return errorResponse("forbidden");

  const log = createLogger({ requestId: requestIdOf(request), route: "demo.start" });
  const auth = getAuth();
  try {
    const result = await startDemo({
      maxActiveCopies: demo.maxActiveCopies,
      loadTemplate: loadDemoTemplate,
      createUsers: () => createPersonaUsers(auth),
      deleteUsers: (userIds) => deletePersonaUsers(auth, userIds),
      clone: cloneDemoBuilding,
      signIn: async (userId) => {
        await auth.api.demoSignIn({ body: { userId }, headers: request.headers });
      },
      log,
    });
    if (!result.ok) return errorResponse("unavailable");
    if (result.recycled > 0) {
      after(() =>
        jobRunners(env, log)
          .purge_demo()
          .catch(() => undefined),
      );
    }
    return Response.json(
      { ok: true, redirect: `/${body.data.locale}/demo/${result.buildingId}` },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    log.error("demo.start_failed", { error });
    return errorResponse("internal");
  }
}
