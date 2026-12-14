import { describe, expect, it } from "vitest";
import { IngestMessage, QueueMessage } from "@/server/queue/messages";

const base = { v: 1, kind: "diagnostic", requestId: "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11" };
const ingest = {
  v: 1,
  kind: "ingest",
  requestId: base.requestId,
  documentId: "0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11",
  buildingId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  actorUserId: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
  contentVersion: 1,
  step: "text",
  runId: "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b",
};

describe("QueueMessage", () => {
  it("accepts the diagnostic probes", () => {
    for (const probe of [{ name: "echo" }, { name: "fail" }]) {
      expect(QueueMessage.safeParse({ ...base, probe }).success).toBe(true);
    }
  });

  it("no longer accepts the retired pdf_text probe", () => {
    const probe = { name: "pdf_text", pdfBase64: "JVBERi0=" };
    expect(QueueMessage.safeParse({ ...base, probe }).success).toBe(false);
  });

  it("rejects unknown versions, kinds and probes", () => {
    expect(QueueMessage.safeParse({ ...base, v: 2, probe: { name: "echo" } }).success).toBe(false);
    expect(
      QueueMessage.safeParse({ ...base, kind: "other", probe: { name: "echo" } }).success,
    ).toBe(false);
    expect(QueueMessage.safeParse({ ...base, probe: { name: "rm" } }).success).toBe(false);
    expect(
      QueueMessage.safeParse({ ...base, requestId: "x", probe: { name: "echo" } }).success,
    ).toBe(false);
  });

  it("accepts every step of the pipeline (M2 + M4 extraction)", () => {
    for (const step of ["text", "classify", "chunk_embed", "extract", "recheck", "derive"]) {
      expect(QueueMessage.safeParse({ ...ingest, step }).success).toBe(true);
    }
  });

  it("rejects unknown steps (verify runs inside extract), bad ids and versions", () => {
    expect(IngestMessage.safeParse({ ...ingest, step: "verify" }).success).toBe(false);
    expect(IngestMessage.safeParse({ ...ingest, documentId: "1" }).success).toBe(false);
    expect(IngestMessage.safeParse({ ...ingest, contentVersion: 0 }).success).toBe(false);
    const { actorUserId: _, ...anonymous } = ingest;
    expect(IngestMessage.safeParse(anonymous).success).toBe(false);
  });
});
