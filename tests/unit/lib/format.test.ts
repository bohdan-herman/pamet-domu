import { describe, expect, it } from "vitest";
import { formatDate, formatShare } from "@/lib/format";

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
});
