// Layer 1 of ADR 0004: who gets `unauthenticated`, who gets `not_found`.
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  user: null as null | { userId: string; email: string; name: string },
}));
const membership = vi.hoisted(() => ({
  value: null as null | {
    membershipId: string;
    role: "board" | "owner";
    unitIds: string[];
    building: {
      id: string;
      name: string;
      city: null;
      unitCount: number;
      viewerBuildingCount: number;
    };
  },
}));

vi.mock("@/server/auth/session", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/server/dal/memberships", () => ({
  findActiveMembership: async () => membership.value,
  findMemberContext: async () => membership.value,
}));

const { AccessError, requireBoard, requireMcpMember, requireMember, requireUser } =
  await import("@/server/auth/guards");

const USER = { userId: "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11", email: "a@test.invalid", name: "A" };
const BUILDING = "0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11";

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: unknown) => (error instanceof AccessError ? error.code : "other"),
  );

describe("guards", () => {
  beforeEach(() => {
    session.user = USER;
    membership.value = {
      membershipId: "m",
      role: "board",
      unitIds: [],
      building: { id: BUILDING, name: "B", city: null, unitCount: 0, viewerBuildingCount: 1 },
    };
  });

  it("require a session", async () => {
    session.user = null;
    expect(await codeOf(requireUser())).toBe("unauthenticated");
    expect(await codeOf(requireMember(BUILDING))).toBe("unauthenticated");
  });

  it("answer not_found for a malformed id or no live membership", async () => {
    expect(await codeOf(requireMember("not-a-uuid"))).toBe("not_found");
    membership.value = null;
    expect(await codeOf(requireMember(BUILDING))).toBe("not_found");
  });

  it("let owners in as members but not as board", async () => {
    membership.value = {
      membershipId: "m",
      role: "owner",
      unitIds: ["u"],
      building: { id: BUILDING, name: "B", city: null, unitCount: 1, viewerBuildingCount: 1 },
    };
    await expect(requireMember(BUILDING)).resolves.toMatchObject({
      role: "owner",
      buildingId: BUILDING,
    });
    expect(await codeOf(requireBoard(BUILDING))).toBe("not_found");
  });

  it("resolve an MCP token's member live, without a cookie session", async () => {
    session.user = null;
    await expect(requireMcpMember(USER.userId, BUILDING)).resolves.toEqual({
      userId: USER.userId,
      buildingId: BUILDING,
      membershipId: "m",
      role: "board",
      unitIds: [],
    });
    expect(await codeOf(requireMcpMember(USER.userId, "not-a-uuid"))).toBe("not_found");
    membership.value = null;
    expect(await codeOf(requireMcpMember(USER.userId, BUILDING))).toBe("not_found");
  });

  it("give the board a board viewer", async () => {
    await expect(requireBoard(BUILDING)).resolves.toMatchObject({
      ...USER,
      role: "board",
      membershipId: "m",
    });
  });
});
