import { describe, expect, it, vi } from "vitest";
import { DEMO_STORY_DATE, type DemoPersonaUsers } from "@/lib/demo";
import { startDemo, type StartDeps } from "@/server/demo/start";
import { capturedLogger } from "../../support/log";

const TEMPLATE = {
  templateId: "t",
  members: [
    { userId: "tm", role: "board" as const, unitLabels: [] },
    { userId: "tj", role: "owner" as const, unitLabels: ["12"] },
    { userId: "tp", role: "owner" as const, unitLabels: ["7"] },
  ],
};
const USERS: DemoPersonaUsers = [
  { key: "jana", userId: "nj" },
  { key: "petr", userId: "np" },
  { key: "marek", userId: "nm" },
];

function deps(overrides: Partial<StartDeps> = {}) {
  const calls = { signIn: [] as string[], deleted: [] as string[][] };
  const d: StartDeps = {
    maxActiveCopies: 5,
    loadTemplate: async () => TEMPLATE,
    createUsers: async () => USERS,
    deleteUsers: async (ids) => {
      calls.deleted.push(ids);
    },
    clone: vi.fn(async () => ({ ok: true as const, buildingId: "copy", recycled: 1 })),
    signIn: async (id) => {
      calls.signIn.push(id);
    },
    log: capturedLogger().log,
    ...overrides,
  };
  return { d, calls };
}

describe("startDemo", () => {
  it("clones with the member map, signs the visitor in as Jana, and keeps the users", async () => {
    const { d, calls } = deps();
    expect(await startDemo(d)).toEqual({ ok: true, buildingId: "copy", recycled: 1 });
    expect(d.clone).toHaveBeenCalledWith({
      templateId: "t",
      map: [
        { from: "tj", to: "nj" },
        { from: "tp", to: "np" },
        { from: "tm", to: "nm" },
      ],
      personas: USERS,
      ttlHours: 24,
      maxActiveCopies: 5,
      storyDate: DEMO_STORY_DATE,
    });
    expect(calls.signIn).toEqual(["nj"]);
    expect(calls.deleted).toEqual([]);
  });

  it("answers unavailable without creating users when the template is missing or malformed", async () => {
    const createUsers = vi.fn(async () => USERS);
    expect(await startDemo(deps({ loadTemplate: async () => null, createUsers }).d)).toEqual({
      ok: false,
      code: "unavailable",
    });
    const broken = { ...TEMPLATE, members: TEMPLATE.members.slice(1) };
    expect(await startDemo(deps({ loadTemplate: async () => broken, createUsers }).d)).toEqual({
      ok: false,
      code: "unavailable",
    });
    expect(createUsers).not.toHaveBeenCalled();
  });

  it("answers demo_full without a session and deletes the new users when every copy is young (M2)", async () => {
    const full = deps({ clone: async () => ({ ok: false as const, code: "demo_full" as const }) });
    expect(await startDemo(full.d)).toEqual({ ok: false, code: "demo_full" });
    expect(full.calls.signIn).toEqual([]);
    expect(full.calls.deleted).toEqual([["nj", "np", "nm"]]);
  });

  it("deletes the persona users again when the clone or the sign-in fails", async () => {
    const failingClone = deps({
      clone: async () => {
        throw new Error("clone failed");
      },
    });
    await expect(startDemo(failingClone.d)).rejects.toThrow("clone failed");
    expect(failingClone.calls.deleted).toEqual([["nj", "np", "nm"]]);

    const failingSignIn = deps({
      signIn: async () => {
        throw new Error("no session");
      },
    });
    await expect(startDemo(failingSignIn.d)).rejects.toThrow("no session");
    expect(failingSignIn.calls.deleted).toEqual([["nj", "np", "nm"]]);
  });
});
