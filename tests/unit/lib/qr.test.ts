import { describe, expect, it } from "vitest";
import { qrPath } from "@/lib/qr";

describe("qrPath", () => {
  it("draws the dark modules of a QR code with a 4-module quiet zone", () => {
    const { size, d } = qrPath("https://pamet-domu.example.dev/cs/invite#K7MP-2QXR-9FTA");
    expect(size).toBeGreaterThanOrEqual(21 + 8);
    // the top-left finder pattern starts right after the quiet zone
    expect(d.startsWith("M4 4h1v1h-1z")).toBe(true);
    expect(d).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
  });
});
