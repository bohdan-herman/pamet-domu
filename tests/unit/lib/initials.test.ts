import { describe, expect, it } from "vitest";
import { initials } from "@/lib/initials";

describe("initials", () => {
  it("takes the first letters of the first and last word", () => {
    expect(initials("Jana Vlčková", "jana@example.cz")).toBe("JV");
    expect(initials("Bohuslava Přibyslavská-Žďárská", "b@example.cz")).toBe("BP");
    expect(initials("  marek   Jan   hájek ", "m@example.cz")).toBe("MH");
  });

  it("keeps one letter for a one-word name", () => {
    expect(initials("Čestmír", "c@example.cz")).toBe("Č");
  });

  it("falls back to the e-mail", () => {
    expect(initials("", "ěva@example.cz")).toBe("Ě");
    expect(initials(" ", "")).toBe("?");
  });
});
