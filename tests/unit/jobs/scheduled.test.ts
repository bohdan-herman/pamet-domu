import { afterEach, describe, expect, it, vi } from "vitest";
import { handleScheduled } from "@/server/jobs/scheduled";

afterEach(() => vi.restoreAllMocks());

const controller = { cron: "*/10 * * * *", scheduledTime: 0, noRetry: () => undefined };

describe("handleScheduled", () => {
  it("dispatches the jobs route and records the tick with its cron", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const dispatch = vi.fn(async () => new Response(null, { status: 200 }));
    await handleScheduled(controller, dispatch);
    expect(dispatch).toHaveBeenCalledWith(
      "/api/internal/jobs",
      { scheduledTime: "1970-01-01T00:00:00.000Z" },
      expect.any(String),
    );
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      msg: "scheduled.tick",
      cron: "*/10 * * * *",
      scheduledTime: "1970-01-01T00:00:00.000Z",
    });
  });

  it("fails the invocation when the jobs route fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dispatch = vi.fn(async () => new Response(null, { status: 500 }));
    await expect(handleScheduled(controller, dispatch)).rejects.toThrow("500");
  });
});
