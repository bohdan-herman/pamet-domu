import { describe, expect, it } from "vitest";
import { extractParams, readExtractResponse } from "@/server/ai/extract";
import { flattenFields, parseFamilyOutput } from "@/server/ai/schemas/extraction";

const f = <T>(value: T, page = 1) => ({ value, quote: `quote of ${String(value)}`, page });

const inspection = {
  equipment: f("gas"),
  performedOn: f("2025-11-18"),
  result: f("pass_with_defects"),
  nextDueOn: f("2026-11-18", 2),
  inspectorName: null,
  defects: [
    { description: f("Netěsnost"), fixBy: f("2027-01-31") },
    { description: f("Koroze"), fixBy: null },
  ],
};

const text = (value: unknown) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify(value) }],
});

describe("readExtractResponse (LLM05: output is untrusted)", () => {
  it("accepts output that matches the family schema", () => {
    const result = readExtractResponse("inspection", text(inspection));
    expect(result.ok).toBe(true);
  });

  it("checks stop_reason before reading anything", () => {
    expect(readExtractResponse("inspection", { stop_reason: "refusal", content: [] })).toEqual({
      ok: false,
      reason: "refusal",
    });
    expect(
      readExtractResponse("inspection", { ...text(inspection), stop_reason: "max_tokens" }),
    ).toEqual({
      ok: false,
      reason: "truncated",
    });
  });

  it("refuses broken JSON, wrong shapes and values outside the enums", () => {
    const broken = { stop_reason: "end_turn", content: [{ type: "text", text: "{" }] };
    expect(readExtractResponse("inspection", broken)).toEqual({
      ok: false,
      reason: "invalid_output",
    });
    expect(readExtractResponse("contract", text(inspection))).toEqual({
      ok: false,
      reason: "invalid_output",
    });
    expect(
      readExtractResponse("inspection", text({ ...inspection, equipment: f("boiler") })),
    ).toEqual({ ok: false, reason: "invalid_output" });
    expect(
      readExtractResponse("inspection", text({ ...inspection, performedOn: f("18. 11. 2025") })),
    ).toEqual({ ok: false, reason: "invalid_output" });
  });
});

describe("extractParams (CLAUDE.md rules 7–8)", () => {
  it("uses structured output and never citations, with a cached system prompt", () => {
    const params = extractParams("claude-opus-5-5", {
      family: "contract",
      pages: [{ pageNo: 1, text: "Smlouva" }],
    });
    expect(params.output_config?.format).toBeDefined();
    expect(JSON.stringify(params)).not.toContain("citations");
    expect(params.model).toBe("claude-opus-5-5");
    expect(Array.isArray(params.system) && params.system[0]?.cache_control).toEqual({
      type: "ephemeral",
    });
    expect("temperature" in params).toBe(false);
  });
});

describe("flattenFields", () => {
  it("keys defects by position and skips absent fields", () => {
    const output = parseFamilyOutput("inspection", inspection);
    if (!output) throw new Error("fixture must parse");
    const fields = flattenFields(output);
    expect(fields.map((x) => `${x.entityKey}/${x.fieldKey}`)).toEqual([
      "inspection/inspection.equipment",
      "inspection/inspection.performed_on",
      "inspection/inspection.result",
      "inspection/inspection.next_due_on",
      "defect:1/defect.description",
      "defect:1/defect.fix_by",
      "defect:2/defect.description",
    ]);
  });

  it("keeps resolution keys unique when a number repeats", () => {
    const resolution = (n: string) => ({
      number: f(n),
      title: f("t"),
      text: f("x"),
      outcome: f("adopted"),
      votesFor: null,
      votesAgainst: null,
      votesAbstain: null,
      topic: f("pets"),
    });
    const output = parseFamilyOutput("minutes", {
      meetingDate: f("2025-05-18"),
      totalVotes: null,
      presentShare: null,
      resolutions: [resolution("4"), resolution("4")],
    });
    if (!output) throw new Error("fixture must parse");
    const keys = new Set(flattenFields(output).map((x) => x.entityKey));
    expect([...keys]).toEqual(["meeting", "resolution:4", "resolution:4#2"]);
  });
});
