import { AskRequest } from "@/features/ask/schemas";
import { requireMember } from "@/server/auth/guards";
import { guardRoute } from "@/server/auth/routes";
import { chatDeps } from "@/server/chat/deps";
import { runChat } from "@/server/chat/stream";
import { getEnv } from "@/server/platform/env";
import { errorResponse, rejectCrossSiteJson, requestIdOf } from "@/server/platform/http";
import { createLogger } from "@/server/platform/logger";
import { withinLimit } from "@/server/platform/ratelimit";
import { sseResponse } from "@/server/platform/sse";
import type { AskEvent } from "@/lib/ask";

const MAX_BODY_BYTES = 16 * 1024;

/**
 * POST /api/chat — one question, answered as server-sent events
 * (architecture § 7.3, § 9.2). Same origin and JSON only (CSRF) → zod →
 * live membership → 10 questions a minute per user → the chat. Errors
 * before the stream use the API's JSON error shape; budget and model
 * outcomes arrive as events.
 */
export async function POST(request: Request): Promise<Response> {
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
  const parsed = AskRequest.safeParse(json);
  if (!parsed.success) return errorResponse("invalid");
  const input = parsed.data;

  const member = await guardRoute(() => requireMember(input.buildingId));
  if (member instanceof Response) return member;

  const env = getEnv();
  if (!(await withinLimit(env.RL_CHAT, `chat:${member.userId}`))) {
    return errorResponse("rate_limited");
  }

  const requestId = requestIdOf(request);
  const log = createLogger({ requestId });
  const events = runChat(
    chatDeps(env, member.role, requestId, log),
    member,
    {
      conversationId: input.conversationId,
      question: input.text,
      idempotencyKey: input.idempotencyKey,
      locale: input.locale,
    },
    request.signal,
  );
  return sseResponse<AskEvent>(events, { type: "error", code: "internal" }, log, "chat");
}
