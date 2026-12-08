import { databaseIsUp } from "@/server/dal/health";
import { getEnv } from "@/server/platform/env";
import { requestIdOf } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";

// Liveness and database ping (architecture § 9.2). No secrets, no details.
export async function GET(request: Request): Promise<Response> {
  const log = createLogger({ requestId: requestIdOf(request), route: "health" });
  let version = "unknown";
  let db: "up" | "down" = "down";
  try {
    version = getEnv().CF_VERSION_METADATA?.id ?? "local";
    db = (await databaseIsUp()) ? "up" : "down";
  } catch (error) {
    log.error("health.failed", { error });
  }
  return Response.json(
    { ok: db === "up", db, version },
    { status: db === "up" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
