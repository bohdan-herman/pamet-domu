import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "@/server/auth/better-auth";

/** Scopes from the signed authorize query (Better Auth fills in the client's defaults). */
export const requestedScopes = (query: URLSearchParams): string[] =>
  (query.get("scope") ?? "").split(" ").filter(Boolean);

/**
 * What the member grants on the consent screen: reading (always, and with
 * it a refresh token when asked for) and creating requests only when she
 * ticked it. Never more than the client asked for, so the provider accepts
 * the narrowed `scope` (RFC 6749 § 3.3).
 */
export function grantedScopes(requested: readonly string[], allowWrite: boolean): string[] {
  const allowed = new Set([
    MCP_READ_SCOPE,
    "offline_access",
    ...(allowWrite ? [MCP_WRITE_SCOPE] : []),
  ]);
  return requested.filter((scope) => allowed.has(scope));
}

/** A Client ID Metadata Document client identifies itself by an https URL. */
export function metadataClientHost(clientId: string): string | null {
  const url = URL.parse(clientId);
  return url?.protocol === "https:" ? url.host : null;
}
