import "server-only";
import { base64url } from "./crypto";

/** A fresh CSP nonce: 128 random bits. */
export function createNonce(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * Strict nonce-based CSP (Next.js CSP guide; threat model TB1). Next.js reads
 * the nonce from the request's Content-Security-Policy header while rendering
 * and puts it on its own scripts; 'strict-dynamic' lets those load chunks.
 */
export function contentSecurityPolicy(nonce: string, options: { https: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    // Turnstile renders its challenge in an iframe (sign-up, sign-in).
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(options.https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** Headers for every response the Worker renders (asserted in tests/e2e). */
/**
 * The nonce in a CSP header value, for the rare inline script a page renders
 * itself (Next.js reads its own nonce from the same request header). None
 * under `next dev`, where worker.ts adds no CSP.
 */
export function cspNonce(csp: string | null): string | undefined {
  return csp?.match(/'nonce-([A-Za-z0-9_-]+)'/)?.[1];
}

export function securityHeaders(options: { https: boolean }): Record<string, string> {
  return {
    ...(options.https
      ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains" }
      : {}),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };
}
