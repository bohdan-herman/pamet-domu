import { describe, expect, it } from "vitest";
import { isProcessing, STAGES, stageOf } from "@/lib/documents";

const done = (step: string) => ({ step, status: "done" });

describe("stageOf (C§18 stage tracker)", () => {
  it("has the six designed stages", () => {
    expect(STAGES).toEqual(["uploaded", "text", "classify", "index", "extract", "review"]);
  });

  it("starts at the upload and moves with finished steps", () => {
    expect(stageOf("uploading", [])).toEqual({ current: 0, failed: false, complete: false });
    expect(stageOf("uploaded", [{ step: "text", status: "pending" }]).current).toBe(1);
    expect(stageOf("processing", [done("text")]).current).toBe(2);
    expect(stageOf("processing", [done("text"), done("classify")]).current).toBe(3);
  });

  it("stays in extraction through pass 1, the recheck and derive (M4)", () => {
    const indexed = [done("text"), done("classify"), done("chunk_embed")];
    expect(stageOf("processing", indexed).current).toBe(4);
    expect(stageOf("processing", [...indexed, done("extract")]).current).toBe(4);
    expect(stageOf("processing", [...indexed, done("extract"), done("recheck")]).current).toBe(4);
    expect(stageOf("processing", [...indexed, done("extract"), done("derive")]).current).toBe(5);
    expect(stageOf("failed", [...indexed, { step: "extract", status: "failed" }])).toEqual({
      current: 4,
      failed: true,
      complete: false,
    });
  });

  it("is complete in review or ready", () => {
    for (const status of ["review", "ready"] as const) {
      expect(stageOf(status, [])).toEqual({ current: 5, failed: false, complete: true });
    }
  });

  it("marks the stage of the failed step", () => {
    const steps = [done("text"), { step: "classify", status: "failed" }];
    expect(stageOf("failed", steps)).toEqual({ current: 2, failed: true, complete: false });
    expect(stageOf("failed", [])).toEqual({ current: 0, failed: true, complete: false });
  });

  it("polls only while a document is being processed", () => {
    expect(isProcessing("uploaded")).toBe(true);
    expect(isProcessing("processing")).toBe(true);
    for (const status of ["uploading", "review", "ready", "failed"] as const) {
      expect(isProcessing(status)).toBe(false);
    }
  });
});
