import "server-only";
import { cache } from "react";
import { z } from "zod";
import type { DemoCopyState } from "@/lib/demo";
import type { BuildingSummary } from "@/server/dal/buildings";
import { loadMcpCaller } from "@/server/dal/mcp-connections";
import { findMemberContext } from "@/server/dal/memberships";
import type { Viewer } from "@/server/db/rls";
import { getSessionUser, type SessionUser } from "./session";

export type MemberRole = "board" | "owner";

/** A user's live membership in one building: all the data layer needs. */
export interface BuildingMember extends Viewer {
  buildingId: string;
  membershipId: string;
  role: MemberRole;
  unitIds: string[];
}

/**
 * A member of one building, loaded live from the database on each request,
 * with the building's summary from the same transaction (frame, titles).
 */
export interface MemberViewer extends SessionUser, BuildingMember {
  building: BuildingSummary;
  /** Set in a private demo copy (M7): its expiry and personas. */
  demo: DemoCopyState | null;
}
export interface BoardViewer extends MemberViewer {
  role: "board";
}

/**
 * Layer 1 of the two authorization layers (ADR 0004): no session →
 * `unauthenticated`; not a member, not the right role or a malformed id →
 * `not_found`, so a forbidden building looks like a missing one.
 */
export class AccessError extends Error {
  constructor(readonly code: "unauthenticated" | "not_found") {
    super(code);
    this.name = "AccessError";
  }
}

/**
 * A private demo copy past its 24 hours (M7): gone for every purpose, as a
 * missing building is; pages say "this demo copy has expired" instead of
 * "not found". The cron deletes the copy within the hour.
 */
export class DemoExpiredError extends AccessError {
  constructor() {
    super("not_found");
    this.name = "DemoExpiredError";
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AccessError("unauthenticated");
  return user;
}

export const requireMember = cache(async (buildingId: string): Promise<MemberViewer> => {
  const user = await requireUser();
  if (!z.uuid().safeParse(buildingId).success) throw new AccessError("not_found");
  const membership = await findMemberContext(user, buildingId);
  if (!membership) throw new AccessError("not_found");
  if (membership.demo && membership.demo.expiresAt.getTime() <= Date.now()) {
    throw new DemoExpiredError();
  }
  return { ...user, buildingId, ...membership };
});

/** A member acting through an assistant: one connection, one building (ADR 0010). */
export interface McpCaller extends BuildingMember {
  mcpConnectionId: string;
  clientId: string;
  scopes: string[];
  /** Calls through this connection today, this one included. */
  dayCalls: number;
}

/**
 * The member behind a verified MCP access token: the same live lookup as
 * requireMember, for the user, building and client the token names, plus
 * the member's grant to that client, which must be active and must predate
 * the token. A removed member, a demoted role or a grant revoked in
 * Settings takes effect on the next call.
 */
export async function requireMcpCaller(token: {
  userId: string;
  buildingId: string;
  clientId: string;
  scopes: string[];
  issuedAt: number;
}): Promise<McpCaller> {
  if (!z.uuid().safeParse(token.buildingId).success) throw new AccessError("not_found");
  const record = await loadMcpCaller(token);
  if (!record) throw new AccessError("not_found");
  const { connectionId, ...membership } = record;
  return {
    userId: token.userId,
    buildingId: token.buildingId,
    ...membership,
    mcpConnectionId: connectionId,
    clientId: token.clientId,
    scopes: token.scopes,
  };
}

export const isBoard = (viewer: MemberViewer): viewer is BoardViewer => viewer.role === "board";

export async function requireBoard(buildingId: string): Promise<BoardViewer> {
  const viewer = await requireMember(buildingId);
  if (!isBoard(viewer)) throw new AccessError("not_found");
  return viewer;
}
