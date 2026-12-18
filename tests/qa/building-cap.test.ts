// QA rerun — the daily building cap the fix pass added (security review M1,
// migration 20261217100300): app.create_building refuses a sixth building
// by the same user within 24 hours, typed `rate_limited`.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createBuilding } from "@/server/dal/buildings";
import { disconnect, withUser } from "../support/rls-module";
import { owner } from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

async function newUser(): Promise<string> {
  const id = randomUUID();
  await owner("insert into auth_users (id, name, email) values ($1, 'Zakladatel', $2)", [
    id,
    `${id}@test.invalid`,
  ]);
  return id;
}

const createdBy = async (userId: string) =>
  Number(
    (
      await owner<{ n: string }>(
        "select count(*)::text as n from buildings where created_by_id = $1",
        [userId],
      )
    )[0]?.n,
  );

/** A promise and the function that settles it. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe("rerun: the daily building cap", () => {
  it("one after another: five buildings, the sixth is rate_limited", async () => {
    const userId = await newUser();
    for (let i = 1; i <= 5; i++) {
      expect((await createBuilding({ userId }, { name: `Dům ${i}` })).ok).toBe(true);
    }
    expect(await createBuilding({ userId }, { name: "Dům 6" })).toEqual({
      ok: false,
      code: "rate_limited",
    });
    expect(await createdBy(userId)).toBe(5);
  });
});

describe("QA-13 the daily building cap does not hold for concurrent requests", () => {
  // create_building counts the user's buildings of the last day and then
  // inserts, with no lock: two transactions that both count 4 both insert.
  // The action's per-user rate limit (RL_AUTH) is the only other bound, and
  // Workers rate limits are per location and eventually consistent.
  it("two concurrent creations at four buildings end with at most five", async () => {
    const userId = await newUser();
    for (let i = 1; i <= 4; i++) {
      expect((await createBuilding({ userId }, { name: `Dům ${i}` })).ok).toBe(true);
    }
    const firstInserted = gate();
    const secondDone = gate();
    // The first creation inserts and holds its transaction open until the
    // second one (a parallel request) has finished.
    const first = withUser({ userId }, async (tx) => {
      await tx.$queryRaw`select app.create_building('Dům 5a')`;
      firstInserted.open();
      await secondDone.wait;
    });
    const second = (async () => {
      await firstInserted.wait;
      try {
        return await createBuilding({ userId }, { name: "Dům 5b" });
      } finally {
        secondDone.open();
      }
    })();
    await Promise.allSettled([first, second]);
    expect(await createdBy(userId)).toBeLessThanOrEqual(5);
  });
});
