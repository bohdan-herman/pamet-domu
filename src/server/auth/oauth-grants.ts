import "server-only";
import type { OAuthServerAuth } from "./better-auth";

/**
 * The OAuth server's own records (auth_oauth_*, auth_svc only), touched
 * through Better Auth's adapter for what the provider has no endpoint for:
 * revoking a member's grant from Settings, the per-IP cap on dynamic client
 * registration and pruning unused clients (ADR 0010, threat model AC9/AC10).
 */

/** Dynamic registrations from one client IP per day (ADR 0010: 10/day). */
export const DCR_PER_IP_PER_DAY = 10;
/** Clients without a live refresh token are deleted after this many days. */
export const CLIENT_UNUSED_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 200;

/**
 * Revokes every refresh token of the member's grant to this client for this
 * building and forgets the consent, so the client must ask again. Access
 * tokens (1 h) are refused at /mcp by the revoked connection already.
 */
export async function revokeOAuthGrant(
  auth: OAuthServerAuth,
  grant: { userId: string; clientId: string; buildingId: string },
): Promise<void> {
  const { adapter } = await auth.$context;
  const where = [
    { field: "userId", value: grant.userId },
    { field: "clientId", value: grant.clientId },
    { field: "referenceId", value: grant.buildingId },
  ];
  await adapter.updateMany({
    model: "oauthRefreshToken",
    where: [...where, { field: "revoked", value: null }],
    update: { revoked: new Date() },
  });
  await adapter.deleteMany({ model: "oauthConsent", where });
}

/** How many clients this (hashed) IP registered in the last 24 hours. */
export async function countRecentRegistrations(
  auth: OAuthServerAuth,
  ipTag: string,
  now: Date = new Date(),
): Promise<number> {
  const { adapter } = await auth.$context;
  return adapter.count({
    model: "oauthClient",
    where: [
      { field: "referenceId", value: ipTag },
      { field: "createdAt", operator: "gt", value: new Date(now.getTime() - DAY_MS) },
    ],
  });
}

/**
 * Marks a freshly registered client with the registering IP's tag (an HMAC,
 * never the address). The provider reads a client's reference id only with
 * the `clientReference` option, which this app does not set.
 */
export async function tagRegistration(
  auth: OAuthServerAuth,
  clientId: string,
  ipTag: string,
): Promise<void> {
  const { adapter } = await auth.$context;
  await adapter.update({
    model: "oauthClient",
    where: [
      { field: "clientId", value: clientId },
      { field: "referenceId", value: null },
    ],
    update: { referenceId: ipTag },
  });
}

/**
 * Deletes clients older than CLIENT_UNUSED_DAYS that hold no live refresh
 * token (deleting a client cascades to its tokens and consents). A client
 * in use keeps a live refresh token, so only abandoned registrations go.
 */
export async function pruneUnusedClients(
  auth: OAuthServerAuth,
  now: Date = new Date(),
): Promise<number> {
  const { adapter } = await auth.$context;
  const candidates = await adapter.findMany<{ clientId: string }>({
    model: "oauthClient",
    where: [
      {
        field: "createdAt",
        operator: "lt",
        value: new Date(now.getTime() - CLIENT_UNUSED_DAYS * DAY_MS),
      },
    ],
    limit: PRUNE_BATCH,
  });
  let pruned = 0;
  for (const { clientId } of candidates) {
    const live = await adapter.count({
      model: "oauthRefreshToken",
      where: [
        { field: "clientId", value: clientId },
        { field: "revoked", value: null },
        { field: "expiresAt", operator: "gt", value: now },
      ],
    });
    if (live > 0) continue;
    await adapter.delete({ model: "oauthClient", where: [{ field: "clientId", value: clientId }] });
    pruned += 1;
  }
  return pruned;
}
