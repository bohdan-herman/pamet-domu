import { afterEach, describe, expect, it, vi } from "vitest";
import { handleQueue } from "@/server/queue/consumer";

const requestId = "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11";
const ingest = {
  v: 1,
  kind: "ingest",
  requestId,
  documentId: "0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11",
  buildingId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  actorUserId: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
  contentVersion: 1,
  step: "text",
  runId: "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b",
};

function message(body: unknown) {
  return { id: "m1", timestamp: new Date(), body, attempts: 1, ack: vi.fn(), retry: vi.fn() };
}

function batch(...messages: ReturnType<typeof message>[]) {
  return {
    queue: "pamet-domu-ingest-local",
    messages,
    metadata: {},
    ackAll: vi.fn(),
    retryAll: vi.fn(),
  } as unknown as MessageBatch<unknown>;
}

const logs = () => {
  const lines: Record<string, unknown>[] = [];
  const push = (line: unknown) => lines.push(JSON.parse(String(line)));
  vi.spyOn(console, "log").mockImplementation(push);
  vi.spyOn(console, "warn").mockImplementation(push);
  vi.spyOn(console, "error").mockImplementation(push);
  return lines;
};

const respond = (status: number) => vi.fn(async () => new Response(null, { status }));

afterEach(() => vi.restoreAllMocks());

describe("handleQueue", () => {
  it("acks an echo probe and logs it with the request id", async () => {
    const lines = logs();
    const echo = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "echo" } });
    const dispatch = respond(200);
    await handleQueue(batch(echo), dispatch);
    expect(echo.ack).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(lines).toContainEqual(expect.objectContaining({ msg: "diagnostic.echo", requestId }));
  });

  it("retries a failing message so Queues can move it to the DLQ", async () => {
    const lines = logs();
    const fail = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "fail" } });
    await handleQueue(batch(fail), respond(200));
    expect(fail.retry).toHaveBeenCalledOnce();
    expect(fail.ack).not.toHaveBeenCalled();
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "queue.message.retry", level: "warn" }),
    );
  });

  it("acks and reports a malformed message instead of retrying it", async () => {
    const lines = logs();
    const bad = message({ v: 1, kind: "unknown", secret: "x" });
    await handleQueue(batch(bad), respond(200));
    expect(bad.ack).toHaveBeenCalledOnce();
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "queue.message.invalid", level: "error" }),
    );
    expect(JSON.stringify(lines)).not.toContain("secret");
  });

  it("handles each message of a batch on its own", async () => {
    logs();
    const ok = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "echo" } });
    const fail = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "fail" } });
    await handleQueue(batch(fail, ok), respond(200));
    expect(fail.retry).toHaveBeenCalledOnce();
    expect(ok.ack).toHaveBeenCalledOnce();
  });

  it("dispatches an ingestion step to the app and acks a 2xx", async () => {
    logs();
    const step = message(ingest);
    const dispatch = respond(200);
    await handleQueue(batch(step), dispatch);
    expect(dispatch).toHaveBeenCalledWith("/api/internal/ingest", ingest, requestId);
    expect(step.ack).toHaveBeenCalledOnce();
  });

  it.each([503, 500, 429])("retries an ingestion step answered with %i", async (status) => {
    logs();
    const step = message(ingest);
    await handleQueue(batch(step), respond(status));
    expect(step.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(step.ack).not.toHaveBeenCalled();
  });

  it("acks (and reports) a step the app rejects for good", async () => {
    const lines = logs();
    const step = message(ingest);
    await handleQueue(batch(step), respond(400));
    expect(step.ack).toHaveBeenCalledOnce();
    expect(lines).toContainEqual(expect.objectContaining({ msg: "queue.ingest.rejected" }));
  });

  it("retries when the dispatch itself throws", async () => {
    logs();
    const step = message(ingest);
    await handleQueue(
      batch(step),
      vi.fn(async () => Promise.reject(new Error("down"))),
    );
    expect(step.retry).toHaveBeenCalledOnce();
  });
});
