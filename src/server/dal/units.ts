import "server-only";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import { withUser } from "@/server/db/rls";
import { audit } from "./audit";

export interface UnitInput {
  label: string;
  floor: number | null;
  shareNumerator: number;
  shareDenominator: number;
}

export interface UnitRow extends UnitInput {
  id: string;
  /** Names of the unit's active owners; only the board gets them. */
  owners: string[];
}

const byLabel = new Intl.Collator("cs", { numeric: true, sensitivity: "base" });

/** Units of the viewer's building; owners' names for the board only (§ 6.1). */
export async function listUnits(viewer: MemberViewer): Promise<UnitRow[]> {
  return withUser(viewer, async (tx) => {
    const units = await tx.unit.findMany({
      where: { buildingId: viewer.buildingId },
      select: { id: true, label: true, floor: true, shareNumerator: true, shareDenominator: true },
    });
    const owners = new Map<string, string[]>();
    if (viewer.role === "board") {
      const links = await tx.unitOwner.findMany({
        where: { buildingId: viewer.buildingId, membership: { status: "active" } },
        select: { unitId: true, membership: { select: { userId: true } } },
      });
      const profiles = await tx.profile.findMany({
        where: { id: { in: [...new Set(links.map((l) => l.membership.userId))] } },
        select: { id: true, displayName: true },
      });
      const names = new Map(profiles.map((p) => [p.id, p.displayName]));
      for (const link of links) {
        const name = names.get(link.membership.userId);
        if (name) owners.set(link.unitId, [...(owners.get(link.unitId) ?? []), name]);
      }
    }
    return units
      .map((unit) => ({ ...unit, owners: owners.get(unit.id) ?? [] }))
      .sort((a, b) => byLabel.compare(a.label, b.label));
  });
}

export type AddUnitsResult = { ok: true; added: number } | { ok: false; existing: string[] };

/** Adds units in one transaction; nothing is added if any label is taken. */
export async function addUnits(viewer: BoardViewer, units: UnitInput[]): Promise<AddUnitsResult> {
  const labels = units.map((u) => u.label);
  try {
    return await withUser(viewer, async (tx) => {
      const taken = await tx.unit.findMany({
        where: { buildingId: viewer.buildingId, label: { in: labels } },
        select: { label: true },
      });
      if (taken.length > 0) return { ok: false, existing: taken.map((t) => t.label) };
      const { count } = await tx.unit.createMany({
        data: units.map((unit) => ({ ...unit, buildingId: viewer.buildingId })),
      });
      await audit(tx, {
        buildingId: viewer.buildingId,
        action: "units.add",
        target: { type: "building", id: viewer.buildingId },
        metadata: { count },
      });
      return { ok: true, added: count };
    });
  } catch (error) {
    // A concurrent request took a label between the check and the insert.
    if (dbErrorInfo(error).sqlState === SQLSTATE.uniqueViolation)
      return { ok: false, existing: [] };
    throw error;
  }
}
