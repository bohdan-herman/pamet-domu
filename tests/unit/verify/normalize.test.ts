import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { foldPlain, normalize, normalizeText } from "@/server/ai/verify/normalize";

describe("normalize (architecture § 7.2)", () => {
  it("collapses whitespace, unifies quotes and dashes, drops soft hyphens", () => {
    expect(normalizeText("„Pro“  hlasovalo\n\t5 218 – tj.­ většina", false)).toBe(
      '"Pro" hlasovalo 5 218 - tj. většina',
    );
  });

  it("joins a word hyphenated at a line break", () => {
    expect(normalizeText("shromáž-\ndění vlastníků", false)).toBe("shromáždění vlastníků");
    // A hyphen before an uppercase letter is a real dash, not hyphenation.
    expect(normalizeText("Brno-\nKrálovo Pole", false)).toBe("Brno- Královo Pole");
  });

  it("composes decomposed Czech letters (NFC) and folds case only when asked", () => {
    const decomposed = "Zápis ze shromáždění".normalize("NFD");
    expect(normalizeText(decomposed, false)).toBe("Zápis ze shromáždění");
    expect(normalizeText(decomposed, true)).toBe("zápis ze shromáždění");
  });

  it("maps every output character back to its input range", () => {
    const input = "  A  b-\nc „d“ ";
    const out = normalize(input, true);
    expect(out.text).toBe('a bc "d"');
    expect(out.starts).toHaveLength(out.text.length);
    for (let i = 0; i < out.text.length; i++) {
      expect(out.starts[i]).toBeLessThan(out.ends[i] ?? 0);
    }
    // "c" comes from input offset 8 (after the hyphenation break).
    expect(input.slice(out.starts[3], out.ends[3])).toBe("c");
  });

  it("foldPlain removes diacritics and case for keyword rules", () => {
    expect(foldPlain("Usnesení č. 4 BYLO přijato")).toBe("usneseni c. 4 bylo prijato");
  });

  it("property: offsets are monotone and inside the input", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme", maxLength: 200 }), fc.boolean(), (input, fold) => {
        const out = normalize(input, fold);
        let last = -1;
        for (let i = 0; i < out.text.length; i++) {
          const start = out.starts[i] ?? -1;
          expect(start).toBeGreaterThanOrEqual(last);
          expect(out.ends[i] ?? 0).toBeLessThanOrEqual(input.length);
          last = start;
        }
      }),
    );
  });

  it("property: normalising is idempotent", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme", maxLength: 200 }), fc.boolean(), (input, fold) => {
        const once = normalizeText(input, fold);
        expect(normalizeText(once, fold)).toBe(once);
      }),
    );
  });

  it("property: whitespace variations do not change the result", () => {
    const word = fc.stringMatching(/^[a-zA-Záčďéěíňóřšťúůýž0-9.,]{1,12}$/);
    const space = fc.constantFrom(" ", "  ", "\n", "\t", " ", " \n ");
    fc.assert(
      fc.property(fc.array(fc.tuple(word, space), { minLength: 1, maxLength: 20 }), (parts) => {
        const spaced = parts.map(([w, s]) => w + s).join("");
        const single = parts.map(([w]) => w).join(" ");
        expect(normalizeText(spaced, false)).toBe(normalizeText(single, false));
      }),
    );
  });
});
