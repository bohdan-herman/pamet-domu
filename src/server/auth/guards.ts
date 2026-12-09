import "server-only";
import { cache } from "react";
import { z } from "zod";
import type { BuildingSummary } from "@/server/dal/buildings";
import { findActiveMembership, findMemberContext } from "@/server/dal/memberships";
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
  return { ...user, buildingId, ...membership };
});

/**
 * The member behind an MCP access token (ADR 0010): the same live lookup as
 * requireMember, for the user and building the verified token names, so a
 * removed member or a demoted role takes effect on the next call.
 */
export async function requireMcpMember(
  userId: string,
  buildingId: string,
): Promise<BuildingMember> {
  if (!z.uuid().safeParse(buildingId).success) throw new AccessError("not_found");
  const membership = await findActiveMembership({ userId }, buildingId);
  if (!membership) throw new AccessError("not_found");
  return { userId, buildingId, ...membership };
}

export const isBoard = (viewer: MemberViewer): viewer is BoardViewer => viewer.role === "board";

export async function requireBoard(buildingId: string): Promise<BoardViewer> {
  const viewer = await requireMember(buildingId);
  if (!isBoard(viewer)) throw new AccessError("not_found");
  return viewer;
}
