import "server-only";
import { withUser, type Viewer } from "@/server/db/rls";
import type { ActiveMembership } from "./memberships";

/**
 * A member's grants to external assistants (ADR 0010, US-16). Each binds one
 * OAuth client to one building; the consent screen writes it, every /mcp
 * call checks and counts it, Settings revokes it. RLS keeps every row
 * private to its member.
 */

export interface McpConnectionDto {
  id: string;
  clientName: string;
  buildingId: string;
  buildingName: string;
  scopes: string[];
  grantedAt: Date;
  lastUsedAt: Date | null;
}

/**
 * Records (or renews) the grant the member just gave on the consent screen.
 * A renewed grant gets a new `grantedAt`, so tokens issued before an
 * earlier revocation stay refused.
 */
export async function saveMcpConnection(
  viewer: Viewer,
  grant: { buildingId: string; clientId: string; clientName: string; scopes: string[] },
): Promise<string> {
  const now = new Date();
  const row = await withUser(viewer, (tx) =>
    tx.mcpConnection.upsert({
      where: {
        userId_buildingId_clientId: {
          userId: viewer.userId,
          buildingId: grant.buildingId,
          clientId: grant.clientId,
        },
      },
      create: {
        userId: viewer.userId,
        buildingId: grant.buildingId,
        clientId: grant.clientId,
        clientName: grant.clientName,
        scopes: grant.scopes,
        grantedAt: now,
      },
      update: {
        clientName: grant.clientName,
        scopes: grant.scopes,
        grantedAt: now,
        revokedAt: null,
      },
      select: { id: true },
    }),
  );
  return row.id;
}

/** The member's active connections in every building she still belongs to. */
export async function listMyMcpConnections(viewer: Viewer): Promise<McpConnectionDto[]> {
  return withUser(viewer, async (tx) => {
    const rows = await tx.mcpConnection.findMany({
      where: { userId: viewer.userId, revokedAt: null },
      orderBy: [{ grantedAt: "desc" }, { id: "desc" }],
      take: 100,
      select: {
        id: true,
        clientName: true,
        buildingId: true,
        scopes: true,
        grantedAt: true,
        lastUsedAt: true,
      },
    });
    // Buildings under RLS: one the member has left is invisible, and so is its connection.
    const buildings = await tx.building.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.buildingId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(buildings.map((b) => [b.id, b.name]));
    return rows.flatMap((row) => {
      const buildingName = names.get(row.buildingId);
      return buildingName === undefined ? [] : [{ ...row, buildingName }];
    });
  });
}

/**
 * Marks the connection revoked; the caller then revokes its OAuth grant.
 * Null when it is not the member's or already revoked.
 */
export async function revokeMcpConnection(
  viewer: Viewer,
  connectionId: string,
): Promise<{ buildingId: string; clientId: string } | null> {
  return withUser(viewer, async (tx) => {
    const row = await tx.mcpConnection.findFirst({
      where: { id: connectionId, userId: viewer.userId, revokedAt: null },
      select: { buildingId: true, clientId: true },
    });
    if (!row) return null;
    await tx.mcpConnection.update({
      where: { id: connectionId },
      data: { revokedAt: new Date() },
      select: { id: true },
    });
    return row;
  });
}

export interface McpCallerRecord extends ActiveMembership {
  connectionId: string;
  /** Calls through this connection today, this one included. */
  dayCalls: number;
}

/**
 * The live state behind one /mcp call, in one transaction: the member's
 * active membership in the token's building and her active connection of
 * the token's client, which must predate the token (a renewed grant
 * refuses older tokens). The call is counted on the connection. Null when
 * any of them is missing.
 */
export async function loadMcpCaller(token: {
  userId: string;
  buildingId: string;
  clientId: string;
  issuedAt: number; // seconds since the epoch
}): Promise<McpCallerRecord | null> {
  return withUser({ userId: token.userId }, async (tx) => {
    const membership = await tx.membership.findFirst({
      where: { buildingId: token.buildingId, userId: token.userId, status: "active" },
      select: { id: true, role: true, units: { select: { unitId: true } } },
    });
    if (!membership) return null;
    const [connection] = await tx.$queryRaw<{ id: string; dayCalls: number }[]>`
      update public.mcp_connections
         set last_used_at = now(),
             day_calls = case when call_day = current_date then day_calls + 1 else 1 end,
             call_day = current_date
       where user_id = ${token.userId}::uuid and building_id = ${token.buildingId}::uuid
         and client_id = ${token.clientId} and revoked_at is null
         and date_trunc('second', granted_at) <= to_timestamp(${token.issuedAt}::bigint)
      returning id, day_calls as "dayCalls"`;
    if (!connection) return null;
    return {
      membershipId: membership.id,
      role: membership.role,
      unitIds: membership.units.map((u) => u.unitId),
      connectionId: connection.id,
      dayCalls: connection.dayCalls,
    };
  });
}
