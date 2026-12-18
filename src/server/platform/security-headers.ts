import "server-only";
import { z } from "zod";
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
export function contentSecurityPolicy(
  nonce: string,
  options: { https: boolean; uploadOrigin?: string | null },
): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    // Presigned uploads go straight to the bucket's S3 endpoint (ADR 0007).
    `connect-src 'self'${options.uploadOrigin ? ` ${options.uploadOrigin}` : ""}`,
    // The pdf.js viewer runs its parser in a same-origin worker (M2.8);
    // without this, worker-src falls back to script-src's 'strict-dynamic'.
    "worker-src 'self'",
    // Turnstile renders its challenge in an iframe (sign-up, sign-in).
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(options.https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

const PresignedUploads = z.object({
  R2_UPLOAD_MODE: z.literal("presigned"),
  R2_ACCOUNT_ID: z.string().regex(/^[0-9a-f]{32}$/),
  R2_JURISDICTION: z.enum(["eu", "default"]),
});

/** The exact R2 S3 origin the browser uploads to, or null (worker mode, unset). */
export function uploadOriginOf(env: unknown): string | null {
  const parsed = PresignedUploads.safeParse(env);
  if (!parsed.success) return null;
  const eu = parsed.data.R2_JURISDICTION === "eu" ? ".eu" : "";
  return `https://${parsed.data.R2_ACCOUNT_ID}${eu}.r2.cloudflarestorage.com`;
}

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
