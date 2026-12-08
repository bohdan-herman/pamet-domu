import { describe, expect, it } from "vitest";
import { negotiateLocale } from "@/i18n/negotiate";

describe("negotiateLocale", () => {
  it.each([
    [null, "cs"],
    ["", "cs"],
    ["en", "en"],
    ["en-US,en;q=0.9", "en"],
    ["cs-CZ,cs;q=0.9,en;q=0.8", "cs"],
    ["de-DE,de;q=0.9,en;q=0.5", "en"],
    ["de,fr", "cs"],
    ["en;q=0.4,cs;q=0.8", "cs"],
    ["EN-gb", "en"],
    ["cs;q=0,en;q=0.1", "en"],
    ["en;q=abc,cs", "cs"],
    ["*", "cs"],
  ])("%j → %s", (header, expected) => {
    expect(negotiateLocale(header)).toBe(expected);
  });

  it("keeps header order when weights tie", () => {
    expect(negotiateLocale("en;q=0.8,cs;q=0.8")).toBe("en");
  });
});
