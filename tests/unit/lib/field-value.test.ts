import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { editInputOf, parseEditText, toEditText } from "@/lib/field-value";

describe("parseEditText", () => {
  it("reads Czech money, integers and per-cent shares", () => {
    expect(parseEditText("contract.price", { text: "1 240 000,50 Kč" })).toBe(1240000.5);
    expect(parseEditText("contract.price", { text: "4850" })).toBe(4850);
    expect(parseEditText("meeting.total_votes", { text: "10 000" })).toBe(10000);
    expect(parseEditText("meeting.total_votes", { text: "10,5" })).toBeNull();
    expect(parseEditText("meeting.present_share", { text: "64,12 %" })).toBe(0.6412);
    expect(parseEditText("meeting.present_share", { text: "140" })).toBeNull();
  });

  it("accepts only real ISO dates", () => {
    expect(parseEditText("defect.fix_by", { text: "2027-01-31" })).toBe("2027-01-31");
    expect(parseEditText("defect.fix_by", { text: "2027-02-30" })).toBeNull();
    expect(parseEditText("defect.fix_by", { text: "31. 1. 2027" })).toBeNull();
  });

  it("reads periods, enums and booleans from their controls", () => {
    expect(parseEditText("contract.notice_period", { text: "3", unit: "months" })).toEqual({
      amount: 3,
      unit: "months",
    });
    expect(parseEditText("contract.notice_period", { text: "3", unit: "weeks" })).toBeNull();
    expect(parseEditText("inspection.equipment", { text: "lift" })).toBe("lift");
    expect(parseEditText("inspection.equipment", { text: "boiler" })).toBeNull();
    expect(parseEditText("contract.auto_renewal", { text: "false" })).toBe(false);
  });

  it("refuses empty text", () => {
    expect(parseEditText("resolution.title", { text: "   " })).toBeNull();
  });
});

describe("editInputOf", () => {
  it("picks the control by kind", () => {
    expect(editInputOf("contract.price")).toEqual({ type: "number", decimals: true, suffix: "Kč" });
    expect(editInputOf("resolution.text")).toEqual({ type: "text", multiline: true });
    expect(editInputOf("inspection.performed_on")).toEqual({ type: "date" });
  });
});

describe("toEditText → parseEditText (property)", () => {
  it("round-trips money", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000_00 }), (minor) => {
        const value = minor / 100;
        expect(parseEditText("contract.price", toEditText("contract.price", value))).toBe(value);
      }),
    );
  });

  it("round-trips shares to four decimals", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000 }), (basis) => {
        const value = basis / 10_000;
        const back = parseEditText(
          "meeting.present_share",
          toEditText("meeting.present_share", value),
        );
        expect(back).toBeCloseTo(value, 6);
      }),
    );
  });

  it("round-trips periods", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 120 }),
        fc.constantFrom("days", "months", "years" as const),
        (amount, unit) => {
          const value = { amount, unit };
          const text = toEditText("contract.notice_period", value);
          expect(parseEditText("contract.notice_period", text)).toEqual(value);
        },
      ),
    );
  });
});
