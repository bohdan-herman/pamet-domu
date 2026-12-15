import "server-only";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { APIError } from "better-auth/api";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins/jwt";
import { authAdapter } from "@/server/db/auth-adapter";
import type { Db } from "@/server/db/client";
import { createWorkersMetadataFetch } from "@/server/mcp/cimd-fetch";
import { createLogger } from "@/server/platform/logger";
import { demoSession } from "./demo-session";

/** Password policy (ASVS 5.0 V6.2): length only, up to 128 characters. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
const DAY_SECONDS = 24 * 60 * 60;
const authLog = createLogger({ component: "auth" });

interface AuthOptions {
  db: Db;
  secret: string;
  baseURL: string;
}

function baseOptions(options: AuthOptions) {
  const secure = options.baseURL.startsWith("https://");
  return {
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
    // RL_SIGNIN (Workers Rate Limiting) guard the actions and OAuth routes instead.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    // Errors only (plugin start-up and OAuth failures would be invisible
    // otherwise), through our logger, which scrubs e-mails and tokens from
    // the message; the extra arguments are dropped unread.
    logger: {
      level: "error",
      log: (level, message) => authLog.error("better_auth", { level, message }),
    },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      cookiePrefix: "pd",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
    },
  } satisfies BetterAuthOptions;
}

/**
 * Self-hosted Better Auth (ADR 0006) on the auth_svc connection. One instance
 * per request: Workers forbid sharing a database client across requests.
 * Sign-up, sign-in and sign-out run through server actions that add zod,
 * Turnstile and rate limits; Better Auth's own HTTP routes are not mounted.
 */
export function createAuth(options: AuthOptions) {
  return betterAuth({
    ...baseOptions(options),
    // demoSession: server-only persona sign-in for demo copies (M7.2).
    plugins: [demoSession(), nextCookies()], // nextCookies last: writes Set-Cookie in server actions
  });
}

export type Auth = ReturnType<typeof createAuth>;

// Scopes of the MCP server (ADR 0010); the read scope is required by /mcp.
/** Read documents, registers and deadlines the member may see (every grant). */
export const MCP_READ_SCOPE = "documents:read";
/** Create requests to the board; for the board also leave announcement drafts (opt-in). */
export const MCP_WRITE_SCOPE = "requests:write";
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE, "offline_access"];

export interface OAuthServerOptions extends AuthOptions {
  /** MCP_RESOURCE_URL: the token audience (RFC 8707). */
  resource: string;
  /** The building chosen on the consent page; set only while consent is given. */
  buildingId?: string;
  /** Live membership, checked whenever a token is issued or refreshed. */
  isMember: (userId: string, buildingId: string) => Promise<boolean>;
}

/**
 * The same instance plus the OAuth 2.1 server for MCP (ADR 0010): JWT
 * access tokens bound to the MCP resource, PKCE S256, public clients
 * through Client ID Metadata Documents (preferred by 2026-07-28 clients)
 * or dynamic registration (capped per IP, pruned), refresh-token rotation. A grant is
 * bound to one building: the consent page passes it as `buildingId`, which
 * becomes the consent's reference id and the token's `building_id` claim.
 * Without a chosen building the consent lookup finds nothing, so every
 * authorization goes through the consent page.
 */
export function createOAuthServerAuth(options: OAuthServerOptions) {
  return betterAuth({
    ...baseOptions(options),
    disabledPaths: ["/token"], // the jwt plugin's session-JWT endpoint
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        resource: options.resource,
        loginPage: "/oauth/sign-in",
        consentPage: "/oauth/consent",
        scopes: MCP_SCOPES,
        // Given explicitly: the seeded resource row must not carry null arrays.
        resources: [
          { identifier: options.resource, name: "Paměť domu MCP", allowedScopes: MCP_SCOPES },
        ],
        resourceSeedScope: "process",
        // Config is the source of truth for the resource's scopes: the
        // default ("insertOnly") kept a row seeded before requests:write
        // existed, and the token endpoint silently dropped the new scope.
        resourceSeedMode: "merge",
        accessTokenExpiresIn: 60 * 60,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Loopback redirect URIs (Claude Code, MCP Inspector) register as native clients.
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: MCP_SCOPES,
        clientRegistrationAllowedScopes: MCP_SCOPES,
        postLogin: {
          page: "/oauth/consent",
          shouldRedirect: () => false,
          consentReferenceId: () => options.buildingId,
        },
        customAccessTokenClaims: async ({ user, referenceId }) => {
          if (!user || !referenceId) return {};
          if (!(await options.isMember(user.id, referenceId))) {
            throw new APIError("BAD_REQUEST", {
              error: "invalid_grant",
              error_description: "building access ended",
            });
          }
          return { building_id: referenceId };
        },
      }),
      cimd({
        fetchClientMetadataResource: createWorkersMetadataFetch(),
        metadataProfile: "mcp-2026-07-28",
        // Workers isolates are short-lived: keep the per-instance budgets small.
        metadataFetchPolicy: { maximumConcurrentFetches: 4, maximumFetchesPerMinute: 30 },
        maxCacheEntries: 100,
      }),
      nextCookies(),
    ],
  });
}

export type OAuthServerAuth = ReturnType<typeof createOAuthServerAuth>;
