import { describe, expect, it } from "vitest";
import { EMBEDDING_DIMENSIONS, fakeEmbed, toVectorLiteral } from "@/server/retrieval/embed";

const norm = (v: number[]) => Math.hypot(...v);
const cosine = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);

describe("fakeEmbed", () => {
  it("is deterministic, 1024-dimensional and unit length", () => {
    const vector = fakeEmbed("Fond oprav a příspěvky vlastníků");
    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(fakeEmbed("Fond oprav a příspěvky vlastníků")).toEqual(vector);
    expect(norm(vector)).toBeCloseTo(1, 6);
  });

  it("puts texts that share words closer than unrelated ones", () => {
    const query = fakeEmbed("příspěvek do fondu oprav");
    const related = fakeEmbed("Výše příspěvku do fondu oprav činí 25 Kč za m²");
    const unrelated = fakeEmbed("Revize výtahu proběhla bez závad");
    expect(cosine(query, related)).toBeGreaterThan(cosine(query, unrelated));
  });

  it("ignores case and diacritics", () => {
    expect(fakeEmbed("PŘÍSPĚVEK")).toEqual(fakeEmbed("prispevek"));
  });

  it("returns a zero vector for text without words", () => {
    expect(fakeEmbed("  — ").every((x) => x === 0)).toBe(true);
  });
});

describe("toVectorLiteral", () => {
  it("writes pgvector text with fixed precision and no NaN", () => {
    expect(toVectorLiteral([0.5, -0.25, Number.NaN])).toBe("[0.500000,-0.250000,0]");
  });
});
