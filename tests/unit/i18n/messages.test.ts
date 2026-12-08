// Copy rules the typesetting relies on (design review M0, M-1 and m-2).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../../../src/i18n/messages");

function strings(locale: string): [string, string][] {
  const out: [string, string][] = [];
  const walk = (value: unknown, path: string) => {
    if (typeof value === "string") out.push([path, value]);
    else if (value && typeof value === "object")
      for (const [key, item] of Object.entries(value)) walk(item, path ? `${path}.${key}` : key);
  };
  for (const file of readdirSync(join(root, locale))) {
    walk(JSON.parse(readFileSync(join(root, locale, file), "utf8")), file);
  }
  return out;
}

describe("messages", () => {
  it("have the same keys in Czech and English", () => {
    const keys = (locale: string) =>
      strings(locale)
        .map(([path]) => path)
        .sort();
    expect(keys("en")).toEqual(keys("cs"));
  });

  it("cs: a space before an en dash is always U+00A0", () => {
    const bad = strings("cs").filter(([, text]) => / –/.test(text));
    expect(bad).toEqual([]);
  });

  it("en: em dashes close up to the words around them (design review M1, m-8)", () => {
    const bad = strings("en").filter(([, text]) => / —|— /.test(text));
    expect(bad).toEqual([]);
  });

  it("en: no straight apostrophes or quotes", () => {
    const bad = strings("en").filter(([, text]) => /['"]/.test(text));
    expect(bad).toEqual([]);
  });
});
