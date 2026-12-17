import "server-only";
import type { BoardViewer, MemberRole } from "@/server/auth/guards";
import { dbErrorInfo } from "@/server/db/errors";
import { withUser } from "@/server/db/rls";
import { audit } from "./audit";

export interface MemberRow {
  membershipId: string;
  name: string;
  email: string;
  role: MemberRole;
  status: "active" | "revoked";
  since: Date;
  units: string[];
  isSelf: boolean;
  /** False for the last active board member (the database refuses it too). */
  canLeaveBoard: boolean;
}

const byLabel = new Intl.Collator("cs", { numeric: true });

/** The member list of the viewer's building (board only, § 6.1). */
export async function listMembers(viewer: BoardViewer): Promise<MemberRow[]> {
  return withUser(viewer, async (tx) => {
    const memberships = await tx.membership.findMany({
      where: { buildingId: viewer.buildingId },
      // id breaks ties: memberships of one clone or seed share created_at (QA-09).
      orderBy: [{ status: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        userId: true,
        role: true,
        status: true,
        createdAt: true,
        units: { select: { unit: { select: { label: true } } } },
      },
    });
    const profiles = await tx.profile.findMany({
      where: { id: { in: memberships.map((m) => m.userId) } },
      select: { id: true, displayName: true, email: true },
    });
    const byId = new Map(profiles.map((p) => [p.id, p]));
    const activeBoard = memberships.filter((m) => m.status === "active" && m.role === "board");
    return memberships.map((m) => ({
      membershipId: m.id,
      name: byId.get(m.userId)?.displayName ?? "",
      email: byId.get(m.userId)?.email ?? "",
      role: m.role,
      status: m.status,
      since: m.createdAt,
      units: m.units.map((u) => u.unit.label).sort(byLabel.compare),
      isSelf: m.userId === viewer.userId,
      canLeaveBoard: !(m.status === "active" && m.role === "board" && activeBoard.length === 1),
    }));
  });
}

export type MemberChangeResult =
  { ok: true } | { ok: false; code: "not_found" | "last_board_member" };

const lastBoardMember = (error: unknown): boolean =>
  dbErrorInfo(error).hint === "last_board_member";

/** Promotes or demotes an active member (US-03); the last board member stays. */
export async function setMemberRole(
  viewer: BoardViewer,
  membershipId: string,
  role: MemberRole,
): Promise<MemberChangeResult> {
  try {
    return await withUser(viewer, async (tx) => {
      const member = await tx.membership.findFirst({
        where: { id: membershipId, buildingId: viewer.buildingId, status: "active" },
        select: { role: true },
      });
      if (!member) return { ok: false, code: "not_found" };
      if (member.role === role) return { ok: true };
      await tx.membership.update({ where: { id: membershipId }, data: { role } });
      await audit(tx, {
        buildingId: viewer.buildingId,
        action: "member.role_change",
        target: { type: "membership", id: membershipId },
        metadata: { from: member.role, to: role },
      });
      return { ok: true };
    });
  } catch (error) {
    if (lastBoardMember(error)) return { ok: false, code: "last_board_member" };
    throw error;
  }
}

/**
 * Revokes a membership and its unit links (US-03). RLS stops the member's
 * next statement: the helpers only count active memberships (T10).
 */
export async function revokeMember(
  viewer: BoardViewer,
  membershipId: string,
): Promise<MemberChangeResult> {
  try {
    return await withUser(viewer, async (tx) => {
      const { count } = await tx.membership.updateMany({
        where: { id: membershipId, buildingId: viewer.buildingId, status: "active" },
        data: { status: "revoked", revokedAt: new Date() },
      });
      if (count === 0) return { ok: false, code: "not_found" };
      await tx.unitOwner.deleteMany({ where: { membershipId, buildingId: viewer.buildingId } });
      await audit(tx, {
        buildingId: viewer.buildingId,
        action: "member.revoke",
        target: { type: "membership", id: membershipId },
      });
      return { ok: true };
    });
  } catch (error) {
    if (lastBoardMember(error)) return { ok: false, code: "last_board_member" };
    throw error;
  }
}

/** Active board members, for the deadline row's "Přiřadit" picker (C§25). */
export async function listBoardPeople(
  viewer: BoardViewer,
): Promise<{ userId: string; name: string }[]> {
  return withUser(viewer, async (tx) => {
    const board = await tx.membership.findMany({
      where: { buildingId: viewer.buildingId, role: "board", status: "active" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { userId: true },
    });
    const profiles = await tx.profile.findMany({
      where: { id: { in: board.map((m) => m.userId) } },
      select: { id: true, displayName: true },
    });
    const names = new Map(profiles.map((p) => [p.id, p.displayName]));
    return board.map((m) => ({ userId: m.userId, name: names.get(m.userId) ?? "" }));
  });
}
