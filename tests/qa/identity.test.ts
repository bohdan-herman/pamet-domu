// QA matrix — buildings, members (memberships), invites, units, MCP
// connections and demo copies (docs/qa § Identity, § MCP, § Demo): create,
// read, update, revoke / delete by actor, and the order of each list.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardViewer } from "@/server/auth/guards";
import {
  createBuilding as createBuildingResult,
  getBuildingSummary,
  listMyBuildings,
} from "@/server/dal/buildings";
import { deleteDemoCopy, listExpiredDemoCopies } from "@/server/dal/demo";
import {
  countInvites,
  createInvite,
  listInvites,
  previewInvite,
  redeemInvite,
  revokeInvite,
} from "@/server/dal/invites";
import {
  listMyMcpConnections,
  revokeMcpConnection,
  saveMcpConnection,
} from "@/server/dal/mcp-connections";
import { listMembers, revokeMember, setMemberRole } from "@/server/dal/members";
import { addUnits, listUnits } from "@/server/dal/units";
import { asActor } from "../support/db";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  forgedBoard,
  owner,
  viewerOf,
  type QaBuilding,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));

/** A new building's id (the daily cap is tested on its own). */
async function createBuilding(...args: Parameters<typeof createBuildingResult>): Promise<string> {
  const created = await createBuildingResult(...args);
  if (!created.ok) throw new Error(created.code);
  return created.id;
}
afterAll(() => disconnect());

async function newUser(name = "Nový uživatel"): Promise<string> {
  const id = randomUUID();
  await owner("insert into auth_users (id, name, email) values ($1, $2, $3)", [
    id,
    name,
    `${id}@test.invalid`,
  ]);
  return id;
}

// ─── buildings ─────────────────────────────────────────────────────────────

describe("buildings", () => {
  it("a signed-in user creates one and becomes its board; anonymous reads none", async () => {
    const userId = await newUser();
    const id = await createBuilding({ userId }, { name: "Dům U Tří lip", city: "Praha" });
    expect(await listMyBuildings({ userId })).toEqual([
      { id, name: "Dům U Tří lip", city: "Praha", role: "board" },
    ]);
    const anonymous = await asActor(null, (c) =>
      c.query("select id from buildings where id = $1", [id]),
    );
    expect(anonymous.rows).toEqual([]);
  });

  it("anonymous cannot create a building", async () => {
    await expect(
      asActor(null, (c) => c.query("select app.create_building('x', null, null, null)")),
    ).rejects.toThrow();
  });

  it("a member of another building gets no summary (forged id)", async () => {
    const b = await createQaBuilding();
    expect(await getBuildingSummary(forgedBoard(b))).toBeNull();
    expect((await getBuildingSummary(viewerOf(b, "owner")))?.unitCount).toBe(2);
  });

  it("observed: renaming or deleting a building is not offered", async () => {
    const dal = await import("@/server/dal/buildings");
    expect(Object.keys(dal).filter((k) => /update|rename|delete/i.test(k))).toEqual([]);
  });
});

// ─── members ───────────────────────────────────────────────────────────────

describe("members", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
  });

  it("the board lists every member (active first) with names and units", async () => {
    const rows = await listMembers(boardOf(b));
    expect(new Set(rows.map((r) => r.name))).toEqual(
      new Set(["Jana Vlčková", "Petr Šimek", "Marie Kopecká-Dvořáčková", "Lukáš Navrátil"]),
    );
    expect(rows.find((r) => r.name === "Marie Kopecká-Dvořáčková")?.units).toEqual(["12"]);
  });

  it("an owner or another building never reads other members' e-mails", async () => {
    const asOwner = await listMembers(viewerOf(b, "owner") as BoardViewer);
    expect(asOwner.filter((r) => !r.isSelf && r.email !== "")).toEqual([]);
    expect(await listMembers(forgedBoard(b))).toEqual([]);
  });

  it("role: the board promotes and demotes; owners and strangers cannot; the last board member stays", async () => {
    const asOwner = viewerOf(b, "owner") as BoardViewer;
    expect(await setMemberRole(asOwner, b.memberships.owner2, "board")).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await setMemberRole(forgedBoard(b), b.memberships.owner2, "board")).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await setMemberRole(boardOf(b), b.memberships.board2, "owner")).toEqual({ ok: true });
    expect(await setMemberRole(boardOf(b), b.memberships.board, "owner")).toEqual({
      ok: false,
      code: "last_board_member",
    });
    expect(await setMemberRole(boardOf(b), b.memberships.board2, "board")).toEqual({ ok: true });
  });

  it("revoke: unit links go, the member leaves the building's lists, a second revoke is not found", async () => {
    expect(await revokeMember(forgedBoard(b), b.memberships.owner2)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await revokeMember(boardOf(b), b.memberships.owner2)).toEqual({ ok: true });
    expect(await revokeMember(boardOf(b), b.memberships.owner2)).toEqual({
      ok: false,
      code: "not_found",
    });
    const rows = await listMembers(boardOf(b));
    expect(rows.at(-1)).toMatchObject({ name: "Lukáš Navrátil", status: "revoked", units: [] });
    expect(await listMyBuildings({ userId: b.users.owner2 })).toEqual([]);
    const units = await listUnits(boardOf(b));
    expect(units.find((u) => u.label === "7")?.owners).toEqual([]);
  });
});

describe("QA-09 the member list has no tie-break for members who joined together", () => {
  // listMembers orders by (status, created_at) only. Memberships created in
  // one transaction (a demo copy's clone, a seed) share created_at, so their
  // order is whatever the heap returns; every other list breaks ties by id.
  let t: QaBuilding;
  beforeAll(async () => {
    t = await createQaBuilding();
    const ids = Array.from({ length: 8 }, () => randomUUID());
    // Inserted in descending id order, in one statement (one now()).
    const sorted = [...ids].sort().reverse();
    for (const id of sorted) {
      await owner("insert into auth_users (id, name, email) values ($1, $2, $3)", [
        id,
        `Člen ${id.slice(0, 4)}`,
        `${id}@test.invalid`,
      ]);
    }
    await owner(
      `insert into memberships (building_id, user_id, role, status, created_at)
       select $1, u, 'owner', 'active', '2026-06-01T10:00:00Z'
         from unnest($2::uuid[]) with ordinality as x(u, n) order by n`,
      [t.id, sorted],
    );
  });

  it("members who joined in the same instant are ordered by a stable key (id)", async () => {
    const rows = await listMembers(boardOf(t));
    const expected = await owner<{ id: string }>(
      "select id::text from memberships where building_id = $1 order by status, created_at, id",
      [t.id],
    );
    expect(rows.map((r) => r.membershipId)).toEqual(expected.map((r) => r.id));
  });
});

// ─── invites ───────────────────────────────────────────────────────────────

describe("invites", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
  });
  const invite = (viewer = boardOf(b), unitId: string | null = null) =>
    createInvite(viewer, { unitId, role: "owner", expiresInDays: 7, maxUses: 1 });

  it("the board creates; an owner or a forged board cannot", async () => {
    expect((await invite()).ok).toBe(true);
    await expect(invite(viewerOf(b, "owner") as BoardViewer)).rejects.toThrow();
    await expect(invite(forgedBoard(b))).rejects.toThrow();
    expect(await invite(forgedBoard(b), b.units.u12)).toEqual({ ok: false, code: "not_found" });
  });

  it("states and order: usable ones first, then newest first", async () => {
    const created = [];
    for (let i = 0; i < 4; i++) {
      const result = await invite(boardOf(b), b.units.u12);
      if (!result.ok) throw new Error(result.code);
      created.push(result.inviteId);
    }
    const [expired, used, revoked, valid] = created as [string, string, string, string];
    await owner(
      "update invites set created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where id = $1",
      [expired],
    );
    await owner("update invites set used_count = max_uses where id = $1", [used]);
    expect(await revokeInvite(boardOf(b), revoked)).toBe(true);
    expect(await revokeInvite(boardOf(b), revoked)).toBe(false);
    expect(await revokeInvite(forgedBoard(b), valid)).toBe(false);
    expect(await revokeInvite(viewerOf(b, "owner") as BoardViewer, valid)).toBe(false);

    const rows = await listInvites(boardOf(b));
    const states = new Map(rows.map((r) => [r.id, r.state]));
    expect([states.get(expired), states.get(used), states.get(revoked), states.get(valid)]).toEqual(
      ["expired", "used", "revoked", "valid"],
    );
    const firstInvalid = rows.findIndex((r) => r.state !== "valid");
    expect(rows.slice(firstInvalid).every((r) => r.state !== "valid")).toBe(true);
    expect(await listInvites(viewerOf(b, "owner") as BoardViewer)).toEqual([]);
    expect(await countInvites(boardOf(b))).toEqual({ total: 5, used: 1 });
  });

  it("anonymous preview by code; redeeming joins once; a revoked code joins nobody", async () => {
    const created = await invite(boardOf(b), b.units.u7);
    if (!created.ok) throw new Error(created.code);
    expect(await previewInvite(created.code)).toMatchObject({ unitLabel: "7", state: "valid" });
    const joiner = await newUser("Nová Sousedka");
    expect(await redeemInvite({ userId: joiner }, created.code)).toEqual({
      ok: true,
      buildingId: b.id,
    });
    const other = await newUser();
    expect(await redeemInvite({ userId: other }, created.code)).toEqual({ ok: false });
    expect(await previewInvite("NOT-A-CODE")).toBeNull();
  });
});

// ─── units ─────────────────────────────────────────────────────────────────

describe("units", () => {
  let b: QaBuilding;
  beforeAll(async () => {
    b = await createQaBuilding();
  });
  const unit = (label: string) => ({ label, floor: 1, shareNumerator: 1, shareDenominator: 100 });

  it("the board adds; nothing is added when a label exists; owners cannot add", async () => {
    expect(await addUnits(boardOf(b), [unit("2"), unit("10"), unit("1A")])).toEqual({
      ok: true,
      added: 3,
    });
    expect(await addUnits(boardOf(b), [unit("3"), unit("12")])).toEqual({
      ok: false,
      existing: ["12"],
    });
    await expect(addUnits(viewerOf(b, "owner") as BoardViewer, [unit("99")])).rejects.toThrow();
    await expect(addUnits(forgedBoard(b), [unit("98")])).rejects.toThrow();
  });

  it("natural order by label; owners' names for the board only", async () => {
    const board = await listUnits(viewerOf(b, "board"));
    expect(board.map((u) => u.label)).toEqual(["1A", "2", "7", "10", "12"]);
    expect(board.find((u) => u.label === "12")?.owners).toEqual(["Marie Kopecká-Dvořáčková"]);
    const asOwner = await listUnits(viewerOf(b, "owner"));
    expect(asOwner.every((u) => u.owners.length === 0)).toBe(true);
    expect(await listUnits(forgedBoard(b))).toEqual([]);
  });
});

// ─── MCP connections ───────────────────────────────────────────────────────

describe("mcp_connections", () => {
  let b: QaBuilding;
  const clientId = `client-${randomUUID().slice(0, 8)}`;
  beforeAll(async () => {
    b = await createQaBuilding();
  });
  const grant = (buildingId = b.id) => ({
    buildingId,
    clientId,
    clientName: "Claude",
    scopes: ["documents:read"],
  });

  it("a member records a grant for her building; not for a building she is not in", async () => {
    const id = await saveMcpConnection({ userId: b.users.owner }, grant());
    expect(id).toBeTypeOf("string");
    await expect(saveMcpConnection({ userId: b.users.owner }, grant(b.otherId))).rejects.toThrow();
  });

  it("each member lists only her own active connections", async () => {
    expect(
      (await listMyMcpConnections({ userId: b.users.owner })).map((c) => c.buildingName),
    ).toEqual(["QA dům"]);
    expect(await listMyMcpConnections({ userId: b.users.owner2 })).toEqual([]);
    expect(await listMyMcpConnections({ userId: b.users.board })).toEqual([]);
  });

  it("only she can revoke it; a revoked one leaves the list; re-granting renews it", async () => {
    const [connection] = await listMyMcpConnections({ userId: b.users.owner });
    const id = connection?.id as string;
    expect(await revokeMcpConnection({ userId: b.users.board }, id)).toBeNull();
    expect(await revokeMcpConnection({ userId: b.users.owner }, id)).toEqual({
      buildingId: b.id,
      clientId,
    });
    expect(await revokeMcpConnection({ userId: b.users.owner }, id)).toBeNull();
    expect(await listMyMcpConnections({ userId: b.users.owner })).toEqual([]);
    expect(await saveMcpConnection({ userId: b.users.owner }, grant())).toBe(id);
    expect(await listMyMcpConnections({ userId: b.users.owner })).toHaveLength(1);
  });

  it("a connection to a building the member left is hidden", async () => {
    await saveMcpConnection({ userId: b.users.owner2 }, grant());
    await revokeMember(boardOf(b), b.memberships.owner2);
    expect(await listMyMcpConnections({ userId: b.users.owner2 })).toEqual([]);
  });
});

// ─── demo copies ───────────────────────────────────────────────────────────

describe("demo copies", () => {
  it("purge deletes only expired copies, never a real building", async () => {
    const real = await createQaBuilding();
    const live = await createQaBuilding();
    const expired = await createQaBuilding();
    for (const [copy, expires] of [
      [live, "now() + interval '1 day'"],
      [expired, "now() - interval '1 minute'"],
    ] as const) {
      await owner(
        `insert into demo_copies (building_id, personas, expires_at) values ($1, $2, ${expires})`,
        [copy.id, JSON.stringify([{ key: "jana", userId: copy.users.board }])],
      );
    }
    const listed = (await listExpiredDemoCopies(50)).map((c) => c.buildingId);
    expect(listed).toContain(expired.id);
    expect(listed).not.toContain(live.id);
    expect(listed).not.toContain(real.id);
    expect(await deleteDemoCopy(real.id)).toBe(false);
    expect(await deleteDemoCopy(live.id)).toBe(false);
    expect(await deleteDemoCopy(expired.id)).toBe(true);
    const left = await owner<{ id: string }>(
      "select id::text from buildings where id = any($1::uuid[])",
      [[real.id, live.id, expired.id]],
    );
    expect(new Set(left.map((r) => r.id))).toEqual(new Set([real.id, live.id]));
  });

  it("a demo copy's row is readable by its members only", async () => {
    const copy = await createQaBuilding();
    await owner(
      `insert into demo_copies (building_id, personas, expires_at) values ($1, $2, now() + interval '1 day')`,
      [copy.id, JSON.stringify([{ key: "jana", userId: copy.users.board }])],
    );
    const read = (userId: string) =>
      asActor({ k: "user", uid: userId }, (c) =>
        c.query("select building_id from demo_copies where building_id = $1", [copy.id]),
      ).then((r) => r.rowCount);
    expect(await read(copy.users.owner)).toBe(1);
    expect(await read(copy.users.outsiderBoard)).toBe(0);
  });
});
