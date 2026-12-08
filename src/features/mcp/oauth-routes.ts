import "server-only";
import { cookies } from "next/headers";
import { negotiateLocale } from "@/i18n/negotiate";
import { getOAuthServerAuth } from "@/server/auth/session";
import { getEnv } from "@/server/platform/env";
import { errorResponse } from "@/server/platform/http";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";

/**
 * The OAuth server's HTTP surface (ADR 0010; M1.7 spike). Better Auth's
 * handler is reached only through this allowlist, and only while MCP_OAUTH
 * is on; everything else under /api/auth stays unmounted (sign-in, sign-up
 * and sign-out remain server actions with zod, Turnstile and rate limits).
 */
const OAUTH_PATHS =
  /^\/(api\/auth\/(oauth2\/(authorize|token|register|revoke)|jwks)|\.well-known\/oauth-(authorization-server|protected-resource)(\/.*)?)$/;
const LIMITED_PATHS = /^\/api\/auth\/oauth2\/(token|register)$/;

export async function handleOAuthRequest(request: Request): Promise<Response> {
  const auth = getOAuthServerAuth();
  const { pathname } = new URL(request.url);
  if (!auth || !OAUTH_PATHS.test(pathname)) return errorResponse("not_found");
  // Better Auth's own limiter is off (per-isolate memory); Workers Rate
  // Limiting caps registration and token requests per client IP.
  if (LIMITED_PATHS.test(pathname)) {
    const allowed = await withinLimit(getEnv().RL_AUTH, `oauth:${clientIp(request.headers)}`);
    if (!allowed) return errorResponse("rate_limited");
  }
  return auth.handler(request);
}

/** Better Auth signs the authorize parameters it hands to our pages; these are its own. */
const SIGNATURE_PARAMS = new Set(["exp", "sig", "ba_iat", "ba_param", "ba_pl"]);
const PENDING_COOKIE = "pd-oauth";
const PENDING_SECONDS = 10 * 60;

/**
 * loginPage: Better Auth sends a signed-out visitor here with the authorize
 * request. It is kept in an HttpOnly cookie while the person signs in with
 * the normal form; /[locale]/oauth/continue then restarts the authorization.
 */
export async function startOAuthSignIn(request: Request): Promise<Response> {
  if (!getOAuthServerAuth()) return errorResponse("not_found");
  const url = new URL(request.url);
  const params = new URLSearchParams(
    [...url.searchParams].filter(([name]) => !SIGNATURE_PARAMS.has(name)),
  );
  if (!params.get("client_id")) return errorResponse("invalid");
  const locale = negotiateLocale(request.headers.get("accept-language"));
  (await cookies()).set(PENDING_COOKIE, params.toString(), {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: PENDING_SECONDS,
  });
  return Response.redirect(new URL(`/${locale}/sign-in?next=/${locale}/oauth/continue`, url), 303);
}

/** After sign-in: back to /oauth2/authorize with the kept request, now with a session. */
export async function continueOAuth(request: Request, locale: string): Promise<Response> {
  if (!getOAuthServerAuth()) return errorResponse("not_found");
  const jar = await cookies();
  const pending = jar.get(PENDING_COOKIE)?.value;
  jar.delete(PENDING_COOKIE);
  const target = pending ? `/api/auth/oauth2/authorize?${pending}` : `/${locale}/b`;
  return Response.redirect(new URL(target, request.url), 303);
}

/** consentPage: the localised consent screen, with Better Auth's signed query intact. */
export function redirectToConsent(request: Request): Response {
  if (!getOAuthServerAuth()) return errorResponse("not_found");
  const url = new URL(request.url);
  const locale = negotiateLocale(request.headers.get("accept-language"));
  return Response.redirect(new URL(`/${locale}/oauth/consent${url.search}`, url), 303);
}
