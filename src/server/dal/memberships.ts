import "server-only";
import { DemoPersonasSchema, type DemoCopyState } from "@/lib/demo";
import { withUser, type Viewer } from "@/server/db/rls";
import type { BuildingSummary } from "./buildings";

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

export interface MemberContext extends ActiveMembership {
  building: BuildingSummary;
  /** Set in a private demo copy (M7): its expiry and personas. */
  demo: DemoCopyState | null;
}

/**
 * The membership, the building summary and, in a demo copy, the copy's
 * state in ONE transaction: every page of a building needs them, and each
 * transaction costs a pooler round trip (M1 open item: members page p95,
 * perf.md). Null as findActiveMembership.
 */
export async function findMemberContext(
  viewer: Viewer,
  buildingId: string,
): Promise<MemberContext | null> {
  return withUser(viewer, async (tx) => {
    const [row, viewerBuildingCount] = await Promise.all([
      tx.membership.findFirst({
        where: { buildingId, userId: viewer.userId, status: "active" },
        select: {
          id: true,
          role: true,
          units: { select: { unitId: true } },
          building: {
            select: {
              id: true,
              name: true,
              city: true,
              _count: { select: { units: true } },
              demoCopy: { select: { expiresAt: true, personas: true } },
            },
          },
        },
      }),
      tx.membership.count({ where: { userId: viewer.userId, status: "active" } }),
    ]);
    if (!row) return null;
    const { building } = row;
    return {
      membershipId: row.id,
      role: row.role,
      unitIds: row.units.map((u) => u.unitId),
      building: {
        id: building.id,
        name: building.name,
        city: building.city,
        unitCount: building._count.units,
        viewerBuildingCount,
      },
      demo: building.demoCopy
        ? {
            expiresAt: building.demoCopy.expiresAt,
            personas: DemoPersonasSchema.parse(building.demoCopy.personas),
          }
        : null,
    };
  });
}
