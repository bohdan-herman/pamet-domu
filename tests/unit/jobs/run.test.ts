import { describe, expect, it, vi } from "vitest";
import type { JobName } from "@/server/jobs/plan";
import { runJobs, type JobRunners } from "@/server/jobs/run";
import { capturedLogger } from "../../support/log";

const runners = (overrides: Partial<JobRunners> = {}): JobRunners => ({
  release_reservations: vi.fn(async () => 1),
  poll_batches: vi.fn(async () => 0),
  reclaim_steps: vi.fn(async () => 2),
  purge_demo: vi.fn(async () => 3),
  prune_oauth_clients: vi.fn(async () => 0),
  purge_retention: vi.fn(async () => 4),
  ...overrides,
});

describe("runJobs", () => {
  it("runs only the named jobs and reports what each did", async () => {
    const r = runners();
    const outcome = await runJobs(["release_reservations", "purge_demo"], r, capturedLogger().log);
    expect(outcome).toEqual({ done: { release_reservations: 1, purge_demo: 3 }, failed: [] });
    expect(r.purge_retention).not.toHaveBeenCalled();
  });

  it("isolates a failing job: the others still run, the failure is reported", async () => {
    const { log, lines } = capturedLogger();
    const r = runners({
      reclaim_steps: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    const names: JobName[] = ["release_reservations", "reclaim_steps", "purge_demo"];
    const outcome = await runJobs(names, r, log);
    expect(outcome.failed).toEqual(["reclaim_steps"]);
    expect(outcome.done).toEqual({ release_reservations: 1, purge_demo: 3 });
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "job.failed", job: "reclaim_steps" }),
    );
  });
});
