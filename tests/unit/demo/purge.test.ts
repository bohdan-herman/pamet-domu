import { describe, expect, it } from "vitest";
import { purgeDemoCopies, type PurgeDeps } from "@/server/demo/purge";
import { capturedLogger } from "../../support/log";

const EXPIRED = [
  { buildingId: "a", userIds: ["a1", "a2"] },
  { buildingId: "b", userIds: ["b1"] },
];

function deps(overrides: Partial<PurgeDeps> = {}) {
  const order: string[] = [];
  const { log, lines } = capturedLogger();
  const d: PurgeDeps = {
    listExpired: async () => EXPIRED,
    deleteUsers: async (ids) => {
      order.push(`users:${ids.join(",")}`);
    },
    deleteFiles: async (id) => {
      order.push(`files:${id}`);
      return 2;
    },
    deleteCopy: async (id) => {
      order.push(`copy:${id}`);
      return true;
    },
    log,
    ...overrides,
  };
  return { d, order, lines };
}

describe("purgeDemoCopies", () => {
  it("deletes users, then files, then the building, copy by copy", async () => {
    const { d, order } = deps();
    expect(await purgeDemoCopies(d)).toEqual({ purged: 2, failed: 0 });
    expect(order).toEqual(["users:a1,a2", "files:a", "copy:a", "users:b1", "files:b", "copy:b"]);
  });

  it("leaves a failing copy for the next run and goes on with the others", async () => {
    const { d, order, lines } = deps({
      deleteFiles: async (id) => {
        if (id === "a") throw new Error("r2 down");
        return 0;
      },
    });
    expect(await purgeDemoCopies(d)).toEqual({ purged: 1, failed: 1 });
    expect(order).not.toContain("copy:a");
    expect(order).toContain("copy:b");
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "demo.purge_failed", buildingId: "a" }),
    );
  });

  it("does not count a copy the database refused to delete", async () => {
    const { d } = deps({ deleteCopy: async () => false });
    expect(await purgeDemoCopies(d)).toEqual({ purged: 0, failed: 0 });
  });
});
