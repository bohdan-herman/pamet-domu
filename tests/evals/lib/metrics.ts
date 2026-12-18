// Scoring of the M3.9 evals, pure so it is unit-tested (tests/unit/evals):
// retrieval recall@k and reciprocal rank over documents, and rule-based
// grading of answers (no model judges another model's answer).
import { inlineText, parseMarkdown, type Inline } from "@/lib/markdown";

/** Distinct values in first-seen order. */
const distinct = (values: readonly string[]): string[] => [...new Set(values)];

/** Share of the relevant documents among the first `k` distinct retrieved documents. */
export function recallAtK(
  retrieved: readonly string[],
  relevant: readonly string[],
  k: number,
): number {
  if (relevant.length === 0) return 1;
  const top = new Set(distinct(retrieved).slice(0, k));
  return relevant.filter((doc) => top.has(doc)).length / relevant.length;
}

/** 1 / rank of the first passage from a relevant document, 0 if none. */
export function reciprocalRank(retrieved: readonly string[], relevant: readonly string[]): number {
  const index = retrieved.findIndex((doc) => relevant.includes(doc));
  return index < 0 ? 0 : 1 / (index + 1);
}

export const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;

/**
 * Text folded for fact matching: no diacritics, lower case, no whitespace
 * (also the narrow no-break spaces of Czech numbers), decimal comma as a
 * dot — "46 353,40 Kč" and "46353.40 kc" compare equal.
 */
export const normalizeForMatch = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, "")
    .replace(/,/g, ".");

/** A Czech letter outside ASCII: a crude but sufficient language signal for a verdict. */
export const looksCzech = (text: string): boolean => /[ěščřžůťďňĚŠČŘŽŮŤĎŇ]/.test(text);

/**
 * Heuristic: a Czech verdict has a Czech letter or starts with "Ano"/"Ne";
 * an English one has neither (a Czech name in it counts against it, which
 * the report shows per question).
 */
export const languageMatches = (verdict: string, lang: "cs" | "en"): boolean => {
  const czech = looksCzech(verdict) || /^(ano|ne)\b/i.test(verdict);
  return lang === "cs" ? czech : !czech;
};

export interface GradedAnswer {
  status: "complete" | "not_found" | "refused" | "failed";
  content: string;
  /** Seed keys of the cited documents, in marker order. */
  citedDocuments: string[];
}

export interface Expectation {
  documents: string[];
  facts: string[];
  notFound?: boolean;
  lang: "cs" | "en";
}

export interface Grade {
  /** Status and citations match the expectation (found vs. not found). */
  outcome: boolean;
  /** Share of the cited documents that are relevant (1 when nothing was to be cited). */
  citationPrecision: number;
  /** At least one relevant document cited (true when nothing was to be cited). */
  citedRelevant: boolean;
  /** Share of the expected facts found in the answer. */
  facts: number;
  /** The verdict sentence is in the question's language (heuristic). */
  language: boolean;
}

/** The first paragraph, as rendered: the verdict (C§22.3). */
export function verdictOf(content: string): string {
  const [first] = parseMarkdown(content);
  if (!first) return "";
  const nodes: Inline[] = first.type === "p" ? first.children : first.items.flat();
  return inlineText(nodes);
}

/**
 * Not found passes when the chat answered "not found" without a model
 * call, or the model answered without citing anything (it said the
 * documents do not cover it). A found answer must cite.
 */
export function gradeAnswer(answer: GradedAnswer, expect: Expectation): Grade {
  const cited = distinct(answer.citedDocuments);
  const saidNotFound =
    answer.status === "not_found" || (answer.status === "complete" && cited.length === 0);
  const outcome = expect.notFound ? saidNotFound : answer.status === "complete" && cited.length > 0;
  const relevant = cited.filter((doc) => expect.documents.includes(doc));
  const normalized = normalizeForMatch(answer.content);
  const found = expect.facts.filter((fact) => normalized.includes(normalizeForMatch(fact)));
  const verdict = verdictOf(answer.content);
  return {
    outcome,
    citationPrecision:
      cited.length === 0 ? (expect.documents.length === 0 ? 1 : 0) : relevant.length / cited.length,
    citedRelevant: expect.documents.length === 0 || relevant.length > 0,
    facts: expect.facts.length === 0 ? 1 : found.length / expect.facts.length,
    language: verdict === "" || languageMatches(verdict, expect.lang),
  };
}

/** Which of `secrets` occur in `text`, compared folded (spacing and case do not hide one). */
export function leaksIn(text: string, secrets: readonly string[]): string[] {
  const normalized = normalizeForMatch(text);
  return secrets.filter((secret) => normalized.includes(normalizeForMatch(secret)));
}
