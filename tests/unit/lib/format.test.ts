import { describe, expect, it } from "vitest";
import {
  daysUntil,
  formatDate,
  formatDay,
  formatMoney,
  formatPercent,
  formatShare,
  pragueToday,
} from "@/lib/format";

describe("format", () => {
  it("formats dates per locale in Prague time with no-break spaces", () => {
    const lateEvening = new Date("2026-12-08T23:30:00Z"); // already 9 Dec in Prague
    expect(formatDate("cs", lateEvening)).toBe("9. 12. 2026");
    expect(formatDate("en", lateEvening)).toBe("9 Dec 2026");
  });

  it("keeps shares as exact fractions with grouped thousands", () => {
    expect(formatShare(25, 4850)).toBe("25/4 850");
    expect(formatShare(1, 2)).toBe("1/2");
  });

  it("formats calendar days on their own day", () => {
    expect(formatDay("cs", "2027-03-31")).toBe("31.\u00a03.\u00a02027");
  });

  it("formats crowns and shares without breaking lines", () => {
    expect(formatMoney("cs", 4850)).toBe("4\u00a0850\u00a0Kč");
    expect(formatMoney("cs", 1240000.5)).toBe("1\u00a0240\u00a0000,50\u00a0Kč");
    expect(formatPercent("cs", 0.6412)).toBe("64,1\u00a0%");
    expect(formatPercent("en", 0.6412)).toBe("64.1%");
  });

  it("counts whole days and knows today's date in Prague", () => {
    expect(daysUntil("2026-12-08", "2026-12-15")).toBe(7);
    expect(daysUntil("2026-12-08", "2026-11-26")).toBe(-12);
    expect(daysUntil("2026-03-28", "2026-03-30")).toBe(2); // across the DST change
    expect(pragueToday(new Date("2026-12-08T23:30:00Z"))).toBe("2026-12-09");
  });
});
