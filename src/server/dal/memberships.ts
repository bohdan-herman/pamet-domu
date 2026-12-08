import "server-only";
import { withUser, type Viewer } from "@/server/db/rls";

export interface ActiveMembership {
  membershipId: string;
  role: "board" | "owner";
  unitIds: string[];
}

/** The caller's live membership in a building, or null (revoked, never joined). */
export async function findActiveMembership(
  viewer: Viewer,
  buildingId: string,
): Promise<ActiveMembership | null> {
  const row = await withUser(viewer, (tx) =>
    tx.membership.findFirst({
      where: { buildingId, userId: viewer.userId, status: "active" },
      select: { id: true, role: true, units: { select: { unitId: true } } },
    }),
  );
  if (!row) return null;
  return { membershipId: row.id, role: row.role, unitIds: row.units.map((u) => u.unitId) };
}
