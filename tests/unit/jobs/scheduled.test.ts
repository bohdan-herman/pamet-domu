import { afterEach, describe, expect, it, vi } from "vitest";
import { handleScheduled } from "@/server/jobs/scheduled";

afterEach(() => vi.restoreAllMocks());

describe("handleScheduled", () => {
  it("records the tick with its cron", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await handleScheduled({ cron: "*/10 * * * *", scheduledTime: 0, noRetry: () => undefined });
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      msg: "scheduled.tick",
      cron: "*/10 * * * *",
      scheduledTime: "1970-01-01T00:00:00.000Z",
    });
  });
});
