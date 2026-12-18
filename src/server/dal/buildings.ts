import "server-only";
import { cache } from "react";
import type { BuildingMember } from "@/server/auth/guards";
import { dbErrorInfo } from "@/server/db/errors";
import { withUser, type Viewer } from "@/server/db/rls";

export interface NewBuilding {
  name: string;
  street?: string;
  city?: string;
  postalCode?: string;
}

/** Creates a building with the caller as its first board member (US-01). */
export type CreateBuildingResult = { ok: true; id: string } | { ok: false; code: "rate_limited" };

/** A new building with the caller on its board; at most five a day (security review M1). */
export async function createBuilding(
  viewer: Viewer,
  input: NewBuilding,
): Promise<CreateBuildingResult> {
  let rows: { id: string }[];
  try {
    rows = await withUser(
      viewer,
      (tx) => tx.$queryRaw<{ id: string }[]>`
        select app.create_building(${input.name}::text, ${input.street ?? null}::text,
          ${input.city ?? null}::text, ${input.postalCode ?? null}::text)::text as id`,
    );
  } catch (error) {
    if (dbErrorInfo(error).hint === "building_limit") return { ok: false, code: "rate_limited" };
    throw error;
  }
  const id = rows[0]?.id;
  if (!id) throw new Error("create_building returned no id");
  return { ok: true, id };
}

export interface MyBuilding {
  id: string;
  name: string;
  city: string | null;
  role: "board" | "owner";
}

/** Buildings the caller is an active member of, oldest membership first. */
export async function listMyBuildings(viewer: Viewer): Promise<MyBuilding[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.membership.findMany({
      where: { userId: viewer.userId, status: "active" },
      orderBy: { createdAt: "asc" },
      select: { role: true, building: { select: { id: true, name: true, city: true } } },
    }),
  );
  return rows.map((row) => ({ ...row.building, role: row.role }));
}

export interface BuildingSummary {
  id: string;
  name: string;
  city: string | null;
  unitCount: number;
  /** How many buildings the viewer is in: the frame offers a switch from two. */
  viewerBuildingCount: number;
}

/**
 * The current building for the app frame, its pages and their titles: one
 * transaction per request (React cache; requireMember returns one viewer).
 */
export const getBuildingSummary = cache(
  async (viewer: BuildingMember): Promise<BuildingSummary | null> =>
    withUser(viewer, async (tx) => {
      const building = await tx.building.findUnique({
        where: { id: viewer.buildingId },
        select: { id: true, name: true, city: true, _count: { select: { units: true } } },
      });
      if (!building) return null;
      const viewerBuildingCount = await tx.membership.count({
        where: { userId: viewer.userId, status: "active" },
      });
      return {
        id: building.id,
        name: building.name,
        city: building.city,
        unitCount: building._count.units,
        viewerBuildingCount,
      };
    }),
);
