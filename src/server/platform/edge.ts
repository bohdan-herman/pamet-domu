import "server-only";
import { errorResponse, REQUEST_ID_HEADER } from "./http";
import { INTERNAL_PREFIX } from "./internal";
import { createLogger } from "./logger";
import {
  contentSecurityPolicy,
  createNonce,
  securityHeaders,
  uploadOriginOf,
} from "./security-headers";

type FetchHandler<E> = (request: Request, env: E, ctx: ExecutionContext) => Promise<Response>;

/**
 * Wraps the OpenNext fetch handler (worker.ts): assigns a request id, a CSP
 * nonce and the security headers, and writes one structured log line per
 * request. Runs in the Worker in place of a Next.js proxy (ADR 0001).
 */
export async function handleFetch<E>(
  request: Request,
  env: E,
  ctx: ExecutionContext,
  next: FetchHandler<E>,
): Promise<Response> {
  const started = Date.now();
  const url = new URL(request.url);
  const https = url.protocol === "https:";
  const requestId = crypto.randomUUID();
  const csp = contentSecurityPolicy(createNonce(), { https, uploadOrigin: uploadOriginOf(env) });
  const log = createLogger({ requestId });

  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId); // never trust a client-supplied id
  headers.set("content-security-policy", csp); // Next.js takes the nonce from here

  let response: Response;
  try {
    // Internal dispatch paths are reachable only from queue() and scheduled().
    response = url.pathname.startsWith(INTERNAL_PREFIX)
      ? errorResponse("not_found")
      : await next(new Request(request, { headers }), env, ctx);
  } catch (error) {
    log.error("request.unhandled", { error });
    response = errorResponse("internal");
  }

  const secured = new Response(response.body, response);
  secured.headers.set("Content-Security-Policy", csp);
  for (const [name, value] of Object.entries(securityHeaders({ https }))) {
    secured.headers.set(name, value);
  }
  secured.headers.set(REQUEST_ID_HEADER, requestId);

  log.info("request", {
    method: request.method,
    path: url.pathname, // never the query string: it may carry user input
    status: secured.status,
    durationMs: Date.now() - started,
  });
  return secured;
}
