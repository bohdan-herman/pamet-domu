import { DraftRequest } from "@/features/inbox/schemas";
import { requireBoard } from "@/server/auth/guards";
import { guardRoute } from "@/server/auth/routes";
import { draftDeps } from "@/server/inbox/deps";
import { runDraft } from "@/server/inbox/draft-reply";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectCrossSiteJson, requestIdOf } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";
import { withinLimit } from "@/server/platform/ratelimit";
import { sseResponse } from "@/server/platform/sse";
import type { DraftEvent } from "@/lib/inbox";

const MAX_BODY_BYTES = 1024;

/**
 * POST /api/b/:building/requests/:id/draft — a drafted reply as
 * server-sent events (US-14, M5.4). Same origin and JSON only (CSRF) →
 * zod → live board membership → RL_CHAT per board member → the draft. A
 * member who is not on the board gets 404, like a request that does not
 * exist. Nothing is sent to the owner here.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/b/[buildingId]/requests/[requestId]/draft">,
): Promise<Response> {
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
  const body = typeof json === "object" && json !== null ? json : {};
  const parsed = DraftRequest.safeParse({ ...body, ...(await params) });
  if (!parsed.success) return errorResponse("invalid");
  const input = parsed.data;

  const board = await guardRoute(() => requireBoard(input.buildingId));
  if (board instanceof Response) return board;

  const env = getEnv();
  if (!(await withinLimit(env.RL_CHAT, `draft:${board.userId}`))) {
    return errorResponse("rate_limited");
  }

  const requestId = requestIdOf(request);
  const log = createLogger({ requestId });
  const events = runDraft(
    draftDeps(env, requestId, log),
    board,
    {
      requestId: input.requestId,
      idempotencyKey: input.idempotencyKey,
      locale: input.locale,
      includeHidden: input.includeHidden,
    },
    request.signal,
  );
  return sseResponse<DraftEvent>(events, { type: "error", code: "internal" }, log, "draft");
}
