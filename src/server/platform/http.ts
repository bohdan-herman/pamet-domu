import "server-only";
import { timingSafeEqual } from "./crypto";

export const REQUEST_ID_HEADER = "x-request-id";

/** The one error shape of the API (architecture § 9). */
export type ErrorCode =
  | "unauthenticated"
  | "not_found"
  | "forbidden"
  | "invalid"
  | "unsupported_media_type"
  | "rate_limited"
  | "over_budget"
  | "conflict"
  | "payload_too_large"
  | "range_not_satisfiable"
  | "unavailable"
  | "demo_full"
  | "internal";

const MESSAGES: Record<ErrorCode, string> = {
  unauthenticated: "Sign in first.",
  not_found: "Not found.",
  forbidden: "Forbidden.",
  invalid: "The request is invalid.",
  unsupported_media_type: "Send JSON.",
  rate_limited: "Too many requests.",
  over_budget: "The usage limit is reached.",
  conflict: "The request conflicts with the current state.",
  payload_too_large: "The request body is too large.",
  range_not_satisfiable: "The range cannot be satisfied.",
  unavailable: "Try again later.",
  demo_full: "Every demo copy is in use. Try again in a few minutes.",
  internal: "Internal error.",
};

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  not_found: 404,
  forbidden: 403,
  invalid: 400,
  unsupported_media_type: 415,
  rate_limited: 429,
  over_budget: 429,
  conflict: 409,
  payload_too_large: 413,
  range_not_satisfiable: 416,
  unavailable: 503,
  demo_full: 503,
  internal: 500,
};

export function errorResponse(code: ErrorCode): Response {
  return Response.json(
    { ok: false, code, message: MESSAGES[code] },
    { status: STATUS[code], headers: { "Cache-Control": "no-store" } },
  );
}

/** Set by worker.ts on every request; random fallback under `next dev`. */
export function requestIdOf(request: Request): string {
  return request.headers.get(REQUEST_ID_HEADER) ?? crypto.randomUUID();
}

/**
 * CSRF guard for JSON route handlers that change state (threat model TB1):
 * the Origin must be our own and the body must be JSON (no simple form posts).
 * Returns an error response, or null when the request may proceed.
 */
export function rejectCrossSiteJson(request: Request): Response | null {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return errorResponse("forbidden");
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType))
    return errorResponse("unsupported_media_type");
  return null;
}

/** Origin check for mutating route handlers that take a non-JSON body (uploads). */
export function rejectCrossSite(request: Request): Response | null {
  return request.headers.get("origin") === new URL(request.url).origin
    ? null
    : errorResponse("forbidden");
}

/**
 * Bearer check for operator-only routes. Missing configuration and a wrong
 * token look the same (404), so the route's existence is not revealed.
 */
export async function rejectUnlessAdmin(
  request: Request,
  token: string | undefined,
): Promise<Response | null> {
  if (!token) return errorResponse("not_found");
  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  return (await timingSafeEqual(presented, token)) ? null : errorResponse("not_found");
}
