import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { typeset, typesetText } from "@/lib/typeset";

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);

describe("typeset (cs)", () => {
  it("sets a spaced en dash with no-break spaces and a <wbr> after it", () => {
    const out = html(typeset("cs", "Co jsme si v domě odhlasovali – a kde to stojí."));
    expect(out).toBe("Co jsme si v domě odhlasovali – <wbr/>a kde to stojí.");
    expect(out).not.toMatch(/ –|– /);
  });

  it("handles a dash already preceded by a no-break space, and several dashes", () => {
    const out = html(typeset("cs", "stránku – jen tak – nic"));
    expect(out).toBe("stránku – <wbr/>jen tak – <wbr/>nic");
  });

  it("leaves unspaced range dashes alone", () => {
    expect(typeset("cs", "8:00–12:00")).toBe("8:00–12:00");
  });

  it("keeps one-letter words with the next word", () => {
    expect(typesetText("cs", "Dům a byt v Brně s výtahem")).toBe("Dům a byt v Brně s výtahem");
    expect(typesetText("cs", "K domu a k bytu")).toBe("K domu a k bytu");
  });

  it("gives plain strings no-break spaces around the dash but no element (m-1)", () => {
    expect(typesetText("cs", "Členové – Dům U Tří lip")).toBe(
      "Členové\u00a0–\u00a0Dům U\u00a0Tří lip",
    );
    expect(typesetText("cs", "Jana Vlčková – vlastnice")).toBe(
      "Jana Vlčková\u00a0–\u00a0vlastnice",
    );
  });

  it("makes a message's no-break space before the dash symmetric (m-1 re-check)", () => {
    expect(typesetText("cs", "krok\u00a0– vlastníci")).toBe("krok\u00a0–\u00a0vlastníci");
    expect(typesetText("cs", "2026\u00a0–\u00a0stížnost")).toBe("2026\u00a0–\u00a0stížnost");
    expect(typesetText("cs", "poslední\u00a0–")).toBe("poslední\u00a0–");
  });

  it("keeps page and resolution numbers with their abbreviation (m-1)", () => {
    expect(typesetText("cs", "Zápis, s. 1 a č. 4")).toBe("Zápis, s.\u00a01 a\u00a0č.\u00a04");
    expect(typesetText("en", "Minutes, p. 2")).toBe("Minutes, p.\u00a02");
    expect(typesetText("cs", "Dům s. r. o.")).toBe("Dům s. r. o.");
  });
});

describe("typeset (en)", () => {
  it("puts a word joiner before every em dash, once", () => {
    expect(typeset("en", "decided—and where—only")).toBe("decided⁠—and where⁠—only");
    expect(typesetText("en", "decided⁠—and")).toBe("decided⁠—and");
  });

  it("curls apostrophes and quotes", () => {
    expect(typesetText("en", `it's the owners' "rules", 'quoted'`)).toBe(
      "it’s the owners’ “rules”, ‘quoted’",
    );
  });

  it("does not touch Czech dashes in English", () => {
    expect(typeset("en", "a – b")).toBe("a – b");
  });
});
