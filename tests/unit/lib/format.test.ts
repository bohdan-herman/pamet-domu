import { describe, expect, it } from "vitest";
import {
  daysUntil,
  formatDate,
  formatDateTime,
  formatDay,
  formatDuration,
  formatMoney,
  formatPercent,
  formatShare,
  formatAgo,
  formatWhen,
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

  it("says when an inbox message arrived (today, yesterday, this year, earlier)", () => {
    const now = new Date("2026-12-08T20:00:00Z"); // 21:00 in Prague
    expect(formatWhen("cs", new Date("2026-12-08T19:41:00Z"), now)).toBe("20:41");
    expect(formatWhen("cs", new Date("2026-12-07T10:00:00Z"), now)).toBe("včera");
    expect(formatWhen("en", new Date("2026-12-07T10:00:00Z"), now)).toBe("yesterday");
    expect(formatWhen("cs", new Date("2026-12-05T10:00:00Z"), now)).toBe("5.\u00a012.");
    expect(formatWhen("en", new Date("2026-12-05T10:00:00Z"), now)).toBe("5\u00a0Dec");
    expect(formatWhen("cs", new Date("2025-03-01T10:00:00Z"), now)).toBe("1.\u00a03.\u00a02025");
    expect(formatDateTime("cs", new Date("2026-12-08T19:41:00Z"))).toBe(
      "8.\u00a012.\u00a02026\u00a020:41",
    );
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("says how long ago in the largest whole unit", () => {
    expect(formatAgo("cs", new Date("2026-12-15T11:59:30Z"), now)).toBe("nyní");
    expect(formatAgo("cs", new Date("2026-12-15T11:55:00Z"), now)).toBe("před 5 min");
    expect(formatAgo("cs", new Date("2026-12-15T10:00:00Z"), now)).toBe("před 2 h");
    expect(formatAgo("en", new Date("2026-12-14T11:00:00Z"), now)).toBe("yesterday");
  });
  it("falls back to the date after a week", () => {
    expect(formatAgo("cs", new Date("2026-12-01T10:00:00Z"), now)).toBe(
      formatDate("cs", new Date("2026-12-01T10:00:00Z")),
    );
  });
});

describe("formatDuration", () => {
  it("reads seconds, then minutes, then hours", () => {
    expect(formatDuration("cs", 48_200)).toBe("48\u00a0s");
    expect(formatDuration("cs", 0)).toBe("1\u00a0s");
    expect(formatDuration("en", 5 * 60_000)).toBe("5\u00a0min");
    expect(formatDuration("cs", 3 * 3_600_000)).toBe("3\u00a0h");
  });
});
