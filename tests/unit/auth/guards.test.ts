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
    demo: null | { expiresAt: Date; personas: { key: "jana"; userId: string }[] };
  },
}));

const connection = vi.hoisted(() => ({
  value: null as null | {
    membershipId: string;
    role: "board" | "owner";
    unitIds: string[];
    connectionId: string;
    dayCalls: number;
  },
  calls: [] as unknown[],
}));

vi.mock("@/server/auth/session", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/server/dal/memberships", () => ({
  findMemberContext: async () => membership.value,
}));
vi.mock("@/server/dal/mcp-connections", () => ({
  loadMcpCaller: async (token: unknown) => {
    connection.calls.push(token);
    return connection.value;
  },
}));

const {
  AccessError,
  DemoExpiredError,
  requireBoard,
  requireMcpCaller,
  requireMember,
  requireUser,
} = await import("@/server/auth/guards");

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
      demo: null,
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
      demo: null,
    };
    await expect(requireMember(BUILDING)).resolves.toMatchObject({
      role: "owner",
      buildingId: BUILDING,
    });
    expect(await codeOf(requireBoard(BUILDING))).toBe("not_found");
  });

  it("let a demo persona in until the copy expires, then answer DemoExpiredError (M7)", async () => {
    const personas = [{ key: "jana" as const, userId: USER.userId }];
    if (!membership.value) throw new Error("set in beforeEach");
    membership.value.demo = { expiresAt: new Date(Date.now() + 60_000), personas };
    await expect(requireMember(BUILDING)).resolves.toMatchObject({ demo: { personas } });
    membership.value.demo = { expiresAt: new Date(Date.now() - 1), personas };
    const error = await requireMember(BUILDING).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DemoExpiredError);
    expect(error).toMatchObject({ code: "not_found" });
    expect(await codeOf(requireBoard(BUILDING))).toBe("not_found");
  });

  it("resolve an MCP token's member and grant live, without a cookie session", async () => {
    session.user = null;
    const token = {
      userId: USER.userId,
      buildingId: BUILDING,
      clientId: "https://client.example.org/meta.json",
      scopes: ["documents:read"],
      issuedAt: 1_800_000_000,
    };
    connection.value = {
      membershipId: "m",
      role: "owner",
      unitIds: ["u"],
      connectionId: "c",
      dayCalls: 3,
    };
    await expect(requireMcpCaller(token)).resolves.toEqual({
      userId: USER.userId,
      buildingId: BUILDING,
      membershipId: "m",
      role: "owner",
      unitIds: ["u"],
      mcpConnectionId: "c",
      clientId: token.clientId,
      scopes: ["documents:read"],
      dayCalls: 3,
    });
    expect(connection.calls.at(-1)).toEqual(token);
    expect(await codeOf(requireMcpCaller({ ...token, buildingId: "not-a-uuid" }))).toBe(
      "not_found",
    );
    connection.value = null; // left the building, or the grant was revoked or renewed
    expect(await codeOf(requireMcpCaller(token))).toBe("not_found");
  });

  it("give the board a board viewer", async () => {
    await expect(requireBoard(BUILDING)).resolves.toMatchObject({
      ...USER,
      role: "board",
      membershipId: "m",
    });
  });
});
