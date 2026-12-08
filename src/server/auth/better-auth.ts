import "server-only";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { authAdapter } from "@/server/db/auth-adapter";
import type { Db } from "@/server/db/client";

/** Password policy (ASVS 5.0 V6.2): length only, up to 128 characters. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
const DAY_SECONDS = 24 * 60 * 60;

/**
 * Self-hosted Better Auth (ADR 0006) on the auth_svc connection. One instance
 * per request: Workers forbid sharing a database client across requests.
 * Sign-up, sign-in and sign-out run through server actions that add zod,
 * Turnstile and rate limits; Better Auth's own HTTP routes are not mounted.
 */
export function createAuth(options: { db: Db; secret: string; baseURL: string }) {
  const secure = options.baseURL.startsWith("https://");
  return betterAuth({
    appName: "Paměť domu",
    baseURL: options.baseURL,
    secret: options.secret,
    database: authAdapter(options.db),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      autoSignIn: true,
      requireEmailVerification: false, // no e-mail provider in the MVP (D4)
    },
    // Validated against auth_sessions on every request (no cookie cache), so
    // sign-out and revocation take effect at once.
    session: { expiresIn: 30 * DAY_SECONDS, updateAge: DAY_SECONDS },
    // Per-isolate memory counters would be meaningless on Workers; RL_AUTH and
    // RL_SIGNIN (Workers Rate Limiting) guard the actions instead.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    // Library messages may name the e-mail in question; our callers log codes.
    logger: { disabled: true },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      cookiePrefix: "pd",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
    },
    plugins: [nextCookies()], // must stay last: writes Set-Cookie in server actions
  });
}

export type Auth = ReturnType<typeof createAuth>;
