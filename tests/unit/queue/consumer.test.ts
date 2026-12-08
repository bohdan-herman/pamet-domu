import { afterEach, describe, expect, it, vi } from "vitest";
import { handleQueue } from "@/server/queue/consumer";
import { fillerPages, textPdf } from "../../../scripts/lib/text-pdf.ts";

const requestId = "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11";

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

afterEach(() => vi.restoreAllMocks());

describe("handleQueue", () => {
  it("acks an echo probe and logs it with the request id", async () => {
    const lines = logs();
    const echo = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "echo" } });
    await handleQueue(batch(echo));
    expect(echo.ack).toHaveBeenCalledOnce();
    expect(echo.retry).not.toHaveBeenCalled();
    expect(lines).toContainEqual(expect.objectContaining({ msg: "diagnostic.echo", requestId }));
  });

  it("retries a failing message so Queues can move it to the DLQ", async () => {
    const lines = logs();
    const fail = message({ v: 1, kind: "diagnostic", requestId, probe: { name: "fail" } });
    await handleQueue(batch(fail));
    expect(fail.retry).toHaveBeenCalledOnce();
    expect(fail.ack).not.toHaveBeenCalled();
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "queue.message.retry", level: "warn" }),
    );
  });

  it("acks and reports a malformed message instead of retrying it", async () => {
    const lines = logs();
    const bad = message({ v: 1, kind: "unknown", secret: "x" });
    await handleQueue(batch(bad));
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
    await handleQueue(batch(fail, ok));
    expect(fail.retry).toHaveBeenCalledOnce();
    expect(ok.ack).toHaveBeenCalledOnce();
  });

  it("extracts text from a PDF probe and logs only counts", async () => {
    const lines = logs();
    const pdfBase64 = Buffer.from(textPdf(fillerPages(3, 10))).toString("base64");
    const pdf = message({
      v: 1,
      kind: "diagnostic",
      requestId,
      probe: { name: "pdf_text", pdfBase64 },
    });
    await handleQueue(batch(pdf));
    expect(pdf.ack).toHaveBeenCalledOnce();
    const result = lines.find((line) => line.msg === "diagnostic.pdf_text");
    expect(result).toMatchObject({ pages: 3 });
    expect(Number(result?.characters)).toBeGreaterThan(1000);
    expect(JSON.stringify(lines)).not.toContain("shromazdeni");
  });
});
