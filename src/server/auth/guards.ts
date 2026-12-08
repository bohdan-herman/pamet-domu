import "server-only";
import { cache } from "react";
import { z } from "zod";
import { findActiveMembership } from "@/server/dal/memberships";
import { getSessionUser, type SessionUser } from "./session";

export type MemberRole = "board" | "owner";

/** A member of one building, loaded live from the database on each request. */
export interface MemberViewer extends SessionUser {
  buildingId: string;
  membershipId: string;
  role: MemberRole;
  unitIds: string[];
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
  const membership = await findActiveMembership(user, buildingId);
  if (!membership) throw new AccessError("not_found");
  return { ...user, buildingId, ...membership };
});

export const isBoard = (viewer: MemberViewer): viewer is BoardViewer => viewer.role === "board";

export async function requireBoard(buildingId: string): Promise<BoardViewer> {
  const viewer = await requireMember(buildingId);
  if (!isBoard(viewer)) throw new AccessError("not_found");
  return viewer;
}
