import { describe, expect, it } from "vitest";
import { MAX_PROBE_PDF_BYTES, QueueMessage } from "@/server/queue/messages";

const base = { v: 1, kind: "diagnostic", requestId: "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11" };

describe("QueueMessage", () => {
  it("accepts the diagnostic probes", () => {
    for (const probe of [
      { name: "echo" },
      { name: "fail" },
      { name: "pdf_text", pdfBase64: "JVBERi0=" },
    ]) {
      expect(QueueMessage.safeParse({ ...base, probe }).success).toBe(true);
    }
  });

  it("rejects unknown versions, kinds and probes", () => {
    expect(QueueMessage.safeParse({ ...base, v: 2, probe: { name: "echo" } }).success).toBe(false);
    expect(
      QueueMessage.safeParse({ ...base, kind: "ingest", probe: { name: "echo" } }).success,
    ).toBe(false);
    expect(QueueMessage.safeParse({ ...base, probe: { name: "rm" } }).success).toBe(false);
    expect(
      QueueMessage.safeParse({ ...base, requestId: "x", probe: { name: "echo" } }).success,
    ).toBe(false);
  });

  it("keeps a PDF probe within the 128 KB message limit", () => {
    const fits = Buffer.alloc(MAX_PROBE_PDF_BYTES).toString("base64");
    const tooBig = Buffer.alloc(MAX_PROBE_PDF_BYTES + 3).toString("base64");
    expect(fits.length).toBeLessThan(128 * 1024);
    const pdf = (pdfBase64: string) => ({ ...base, probe: { name: "pdf_text", pdfBase64 } });
    expect(QueueMessage.safeParse(pdf(fits)).success).toBe(true);
    expect(QueueMessage.safeParse(pdf(tooBig)).success).toBe(false);
    expect(QueueMessage.safeParse(pdf("not base64!")).success).toBe(false);
  });
});
