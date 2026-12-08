import { describe, expect, it } from "vitest";
import { parseUnitLines } from "@/features/units/parse";

describe("parseUnitLines", () => {
  it("reads label; floor; share lines, with an empty floor and spaced thousands", () => {
    expect(parseUnitLines("12; 3; 25/4850\n\n 7;; 31/4 850 \nA-3\t-1\t1/2")).toEqual({
      ok: true,
      units: [
        { label: "12", floor: 3, shareNumerator: 25, shareDenominator: 4850 },
        { label: "7", floor: null, shareNumerator: 31, shareDenominator: 4850 },
        { label: "A-3", floor: -1, shareNumerator: 1, shareDenominator: 2 },
      ],
    });
  });

  it("names every bad line with its problem", () => {
    const result = parseUnitLines(
      [
        "12; 3; 25/4850",
        "13; x; 1/2",
        "14; 1; 0,52 %",
        "15; 1",
        "12; 1; 1/2",
        "; 1; 1/2",
        "16; 1; 3/2",
      ].join("\n"),
    );
    expect(result).toEqual({
      ok: false,
      problems: [
        { line: 2, problem: "floor" },
        { line: 3, problem: "share" },
        { line: 4, problem: "format" },
        { line: 5, problem: "duplicate", label: "12" },
        { line: 6, problem: "label" },
        { line: 7, problem: "share" },
      ],
    });
  });

  it("refuses empty input and more than 500 units", () => {
    expect(parseUnitLines(" \n ")).toEqual({ ok: false, empty: true });
    const many = Array.from({ length: 501 }, (_, i) => `${i}; 1; 1/1000`).join("\n");
    expect(parseUnitLines(many)).toEqual({ ok: false, tooMany: true });
  });
});
