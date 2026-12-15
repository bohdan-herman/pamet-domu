import { describe, expect, it } from "vitest";
import { dueJobs } from "@/server/jobs/plan";

const at = (iso: string) => new Date(iso);

describe("dueJobs (ADR 0011 schedule)", () => {
  it("runs the cheap jobs on every tick", () => {
    expect(dueJobs(at("2026-12-15T14:20:00Z"))).toEqual(["release_reservations", "poll_batches"]);
  });

  it("adds the hourly jobs on the first tick of an hour", () => {
    expect(dueJobs(at("2026-12-15T14:00:00Z"))).toEqual([
      "release_reservations",
      "poll_batches",
      "reclaim_steps",
      "purge_demo",
      "prune_oauth_clients",
    ]);
    // A late trigger still counts as the first tick.
    expect(dueJobs(at("2026-12-15T14:09:59Z"))).toContain("purge_demo");
    expect(dueJobs(at("2026-12-15T14:10:00Z"))).not.toContain("purge_demo");
  });

  it("purges old ledger rows once a day, at 03:00 UTC only", () => {
    expect(dueJobs(at("2026-12-15T03:00:00Z"))).toContain("purge_retention");
    expect(dueJobs(at("2026-12-15T03:10:00Z"))).not.toContain("purge_retention");
    // 03:00 in Prague (winter, UTC+1) is 02:00 UTC: not yet.
    expect(dueJobs(at("2026-12-15T02:00:00Z"))).not.toContain("purge_retention");
  });
});
