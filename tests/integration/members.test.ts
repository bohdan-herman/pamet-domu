// The data layer of M1 against real Postgres (US-01–03): the app-level
// checks and RLS together. A forged viewer (a guard bug) must still get
// nothing from the database, and revocation takes effect on the very next
// statement (ADR 0004 T10, web half).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer, MemberViewer } from "@/server/auth/guards";
import {
  createBuilding as createBuildingResult,
  getBuildingSummary,
  listMyBuildings,
} from "@/server/dal/buildings";
import {
  createInvite,
  listInvites,
  previewInvite,
  redeemInvite,
  revokeInvite,
} from "@/server/dal/invites";
import { listMembers, revokeMember, setMemberRole } from "@/server/dal/members";
import { findActiveMembership, findMemberContext } from "@/server/dal/memberships";
import { addUnits, listUnits } from "@/server/dal/units";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));

/** A new building's id (the daily cap is tested on its own). */
async function createBuilding(...args: Parameters<typeof createBuildingResult>): Promise<string> {
  const created = await createBuildingResult(...args);
  if (!created.ok) throw new Error(created.code);
  return created.id;
}
afterAll(() => disconnect());

async function newUser(name: string) {
  const userId = randomUUID();
  const email = `${userId}@test.invalid`;
  await ownerQuery(`insert into auth_users (id, name, email) values ($1, $2, $3)`, [
    userId,
    name,
    email,
  ]);
  return { userId, email, name };
}

async function viewerOf(user: { userId: string; email: string; name: string }, buildingId: string) {
  const membership = await findMemberContext(user, buildingId);
  if (!membership) throw new Error("not a member");
  return { ...user, buildingId, ...membership } satisfies MemberViewer;
}

const asBoard = (viewer: MemberViewer): BoardViewer => {
  if (viewer.role !== "board") throw new Error("not board");
  return { ...viewer, role: "board" };
};

describe("a building from creation to a second member", () => {
  let chair: Awaited<ReturnType<typeof newUser>>;
  let jana: Awaited<ReturnType<typeof newUser>>;
  let buildingId: string;
  let board: BoardViewer;

  beforeAll(async () => {
    chair = await newUser("Marek Hájek");
    jana = await newUser("Jana Vlčková");
    buildingId = await createBuilding(chair, { name: "Dům U Tří lip", city: "Brno" });
    board = asBoard(await viewerOf(chair, buildingId));
  });

  it("makes the creator its board member", async () => {
    expect(await listMyBuildings(chair)).toEqual([
      { id: buildingId, name: "Dům U Tří lip", city: "Brno", role: "board" },
    ]);
    expect(await getBuildingSummary(board)).toMatchObject({ name: "Dům U Tří lip", unitCount: 0 });
  });

  it("adds units in bulk and refuses taken labels as a whole", async () => {
    const result = await addUnits(board, [
      { label: "12", floor: 3, shareNumerator: 25, shareDenominator: 4850 },
      { label: "7", floor: 2, shareNumerator: 31, shareDenominator: 4850 },
      { label: "10", floor: null, shareNumerator: 40, shareDenominator: 4850 },
    ]);
    expect(result).toEqual({ ok: true, added: 3 });
    expect((await listUnits(board)).map((u) => u.label)).toEqual(["7", "10", "12"]);
    expect(
      await addUnits(board, [
        { label: "12", floor: null, shareNumerator: 1, shareDenominator: 2 },
        { label: "99", floor: null, shareNumerator: 1, shareDenominator: 2 },
      ]),
    ).toEqual({ ok: false, existing: ["12"] });
    expect(await listUnits(board)).toHaveLength(3);
  });

  it("invites Jana to unit 12; the code previews and redeems once", async () => {
    const unit12 = (await listUnits(board)).find((u) => u.label === "12");
    const invite = await createInvite(board, {
      unitId: unit12?.id ?? null,
      role: "owner",
      expiresInDays: 14,
      maxUses: 1,
    });
    if (!invite.ok) throw new Error("invite not created");
    expect(invite.code).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}$/);
    expect(invite.unitLabel).toBe("12");
    const days = (invite.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);

    expect(await previewInvite(invite.code)).toMatchObject({
      buildingName: "Dům U Tří lip",
      unitLabel: "12",
      role: "owner",
      state: "valid",
    });
    expect(await redeemInvite(jana, invite.code)).toEqual({ ok: true, buildingId });
    expect(await redeemInvite(await newUser("Someone"), invite.code)).toEqual({ ok: false });
    expect((await previewInvite(invite.code))?.state).toBe("used");

    const janaViewer = await viewerOf(jana, buildingId);
    expect(janaViewer).toMatchObject({ role: "owner", unitIds: [unit12?.id] });
    expect((await listUnits(board)).find((u) => u.label === "12")?.owners).toEqual([
      "Jana Vlčková",
    ]);
    expect((await listUnits(janaViewer)).every((u) => u.owners.length === 0)).toBe(true);
  });

  it("lists members with names for the board and guards the last board member", async () => {
    const members = await listMembers(board);
    expect(members.map((m) => [m.name, m.role, m.units, m.canLeaveBoard])).toEqual([
      ["Marek Hájek", "board", [], false],
      ["Jana Vlčková", "owner", ["12"], true],
    ]);
    const self = members.find((m) => m.isSelf);
    expect(await setMemberRole(board, self?.membershipId ?? "", "owner")).toEqual({
      ok: false,
      code: "last_board_member",
    });
    expect(await revokeMember(board, self?.membershipId ?? "")).toEqual({
      ok: false,
      code: "last_board_member",
    });
  });

  it("promotes and demotes, and audits both", async () => {
    const janasMembership = (await listMembers(board)).find((m) => m.name === "Jana Vlčková");
    const id = janasMembership?.membershipId ?? "";
    expect(await setMemberRole(board, id, "board")).toEqual({ ok: true });
    expect((await viewerOf(jana, buildingId)).role).toBe("board");
    expect(await setMemberRole(board, id, "owner")).toEqual({ ok: true });
    expect(
      await ownerQuery(
        `select metadata from audit_log where building_id = $1 and action = 'member.role_change' order by created_at`,
        [buildingId],
      ),
    ).toEqual([
      { metadata: { from: "owner", to: "board" } },
      { metadata: { from: "board", to: "owner" } },
    ]);
  });

  it("lists and revokes invites", async () => {
    const invite = await createInvite(board, {
      unitId: null,
      role: "board",
      expiresInDays: 1,
      maxUses: 2,
    });
    if (!invite.ok) throw new Error("invite not created");
    expect((await listInvites(board))[0]).toMatchObject({
      id: invite.inviteId,
      state: "valid",
      unitLabel: null,
    });
    expect(await revokeInvite(board, invite.inviteId)).toBe(true);
    expect(await revokeInvite(board, invite.inviteId)).toBe(false);
    expect((await listInvites(board)).find((i) => i.id === invite.inviteId)?.state).toBe("revoked");
    expect(await redeemInvite(await newUser("Late"), invite.code)).toEqual({ ok: false });
  });

  it("refuses an invite for a unit of another building", async () => {
    const other = await newUser("Other chair");
    const otherBuilding = await createBuilding(other, { name: "Jiný dům" });
    const otherBoard = asBoard(await viewerOf(other, otherBuilding));
    await addUnits(otherBoard, [
      { label: "1", floor: null, shareNumerator: 1, shareDenominator: 1 },
    ]);
    const foreignUnit = (await listUnits(otherBoard))[0]?.id ?? null;
    expect(
      await createInvite(board, {
        unitId: foreignUnit,
        role: "owner",
        expiresInDays: 1,
        maxUses: 1,
      }),
    ).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  it("revocation takes effect on the next statement (T10)", async () => {
    const janaViewer = await viewerOf(jana, buildingId);
    expect(await listUnits(janaViewer)).toHaveLength(3);

    expect(await revokeMember(board, janaViewer.membershipId)).toEqual({ ok: true });

    // Layer 1: the live membership lookup no longer finds her …
    expect(await findActiveMembership(jana, buildingId)).toBeNull();
    expect(await listMyBuildings(jana)).toEqual([]);
    // … and layer 2: even with the stale viewer of her previous request,
    // the database returns nothing.
    expect(await listUnits(janaViewer)).toEqual([]);
    expect(await getBuildingSummary(janaViewer)).toBeNull();
    expect(
      await ownerQuery(`select count(*)::int as n from unit_owners where membership_id = $1`, [
        janaViewer.membershipId,
      ]),
    ).toEqual([{ n: 0 }]);
  });
});

describe("a second user and the first user's building", () => {
  it("cannot see or change it through any data-layer function, even with a forged viewer", async () => {
    const chair = await newUser("Chair");
    const buildingId = await createBuilding(chair, { name: "Private house" });
    const board = asBoard(await viewerOf(chair, buildingId));
    await addUnits(board, [{ label: "1", floor: 1, shareNumerator: 1, shareDenominator: 2 }]);

    const intruder = await newUser("Intruder");
    expect(await findActiveMembership(intruder, buildingId)).toBeNull();
    expect(await findMemberContext(intruder, buildingId)).toBeNull();
    expect(await listMyBuildings(intruder)).toEqual([]);

    // A guard bug that hands the intruder a board viewer of building A:
    const forged: BoardViewer = {
      ...intruder,
      buildingId,
      membershipId: randomUUID(),
      role: "board",
      unitIds: [],
      building: { id: buildingId, name: "", city: null, unitCount: 0, viewerBuildingCount: 0 },
      demo: null,
    };
    expect(await getBuildingSummary(forged)).toBeNull();
    expect(await listUnits(forged)).toEqual([]);
    expect(await listMembers(forged)).toEqual([]);
    expect(await listInvites(forged)).toEqual([]);
    expect(await setMemberRole(forged, board.membershipId, "owner")).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await revokeMember(forged, board.membershipId)).toEqual({
      ok: false,
      code: "not_found",
    });
    await expect(
      addUnits(forged, [{ label: "2", floor: null, shareNumerator: 1, shareDenominator: 2 }]),
    ).rejects.toThrow();
    await expect(
      createInvite(forged, { unitId: null, role: "board", expiresInDays: 1, maxUses: 1 }),
    ).rejects.toThrow();
    expect(await listUnits(board)).toHaveLength(1);
  });
});

describe("building creation (security review M1)", () => {
  it("refuses a sixth building by the same user within a day", async () => {
    const maker = await newUser("Maker");
    for (let i = 0; i < 5; i++) await createBuilding(maker, { name: `Dům ${i}` });
    expect(await createBuildingResult(maker, { name: "Dům 6" })).toEqual({
      ok: false,
      code: "rate_limited",
    });
    expect(await listMyBuildings(maker)).toHaveLength(5);
  });
});
