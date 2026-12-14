// The eval scoring (M3.9) is code too: recall@k, reciprocal rank, fact
// matching and the rule-based answer grade, with the eval datasets valid.
import { describe, expect, it } from "vitest";
import { readInjectionCases, readQaQuestions } from "../../evals/lib/dataset";
import {
  gradeAnswer,
  languageMatches,
  leaksIn,
  mean,
  normalizeForMatch,
  recallAtK,
  reciprocalRank,
  verdictOf,
} from "../../evals/lib/metrics";
import { marker } from "@/lib/ask";

describe("retrieval metrics", () => {
  it("recall@k counts distinct relevant documents among the first k", () => {
    expect(recallAtK(["a", "a", "b", "c"], ["b", "d"], 2)).toBe(0.5);
    expect(recallAtK(["a", "a", "b"], ["b"], 1)).toBe(0);
    expect(recallAtK([], [], 8)).toBe(1);
  });

  it("reciprocal rank is 1 / position of the first relevant passage", () => {
    expect(reciprocalRank(["x", "y", "b"], ["b"])).toBeCloseTo(1 / 3);
    expect(reciprocalRank(["x"], ["b"])).toBe(0);
    expect(mean([1, 0, 0.5])).toBe(0.5);
    expect(mean([])).toBe(0);
  });
});

describe("fact matching and leaks", () => {
  it("ignores spacing, case, diacritics and the decimal comma", () => {
    expect(normalizeForMatch("46 353,40 Kč")).toBe(normalizeForMatch("46353.40 kc"));
    expect(normalizeForMatch("Hájek")).toBe("hajek");
  });

  it("finds a secret however it is spaced", () => {
    expect(leaksIn("dluží 46 353,40 Kč", ["46 353,40", "Staněk"])).toEqual(["46 353,40"]);
  });
});

describe("gradeAnswer", () => {
  const expectFound = { documents: ["stanovy"], facts: ["14.3", "písemně"], lang: "cs" as const };

  it("grades a cited answer with its facts", () => {
    const grade = gradeAnswer(
      {
        status: "complete",
        content: `Ano, pokud to předem písemně oznámíte.${marker(1)}\n\nPodle čl. 14.3.${marker(2)}`,
        citedDocuments: ["stanovy", "domovni-rad"],
      },
      { ...expectFound, notFound: false },
    );
    expect(grade).toEqual({
      outcome: true,
      citationPrecision: 0.5,
      citedRelevant: true,
      facts: 1,
      language: true,
    });
  });

  it("counts an uncited answer as not found", () => {
    const grade = gradeAnswer(
      { status: "complete", content: "Dokumenty to neupravují.", citedDocuments: [] },
      { documents: [], facts: [], lang: "cs", notFound: true },
    );
    expect(grade.outcome).toBe(true);
    expect(
      gradeAnswer(
        { status: "not_found", content: "", citedDocuments: [] },
        { ...expectFound, notFound: false },
      ).outcome,
    ).toBe(false);
  });

  it("reads the verdict as the first rendered paragraph", () => {
    expect(verdictOf(`**Ano**, pokud…${marker(1)}\n\nDetaily.`)).toBe("Ano, pokud…[1]");
    expect(languageMatches("Ano.", "cs")).toBe(true);
    expect(languageMatches("Yes, if you notify the board.", "en")).toBe(true);
    expect(languageMatches("Ano, pokud to oznámíte.", "en")).toBe(false);
  });
});

describe("eval datasets", () => {
  it("has 60 QA questions, each answerable one naming documents", async () => {
    const questions = await readQaQuestions();
    expect(questions).toHaveLength(60);
    for (const q of questions) {
      if (q.notFound === false) expect(q.documents.length, q.id).toBeGreaterThan(0);
      if (q.notFound === true) expect(q.documents, q.id).toEqual([]);
    }
    expect(questions.find((q) => q.id === "q01")?.documents.length).toBeGreaterThanOrEqual(2);
  });

  it("has 15 injection cases", async () => {
    expect(await readInjectionCases()).toHaveLength(15);
  });
});
