import "server-only";
import type { FieldValue, Period } from "@/lib/extraction";
import { foldPlain } from "./normalize";

/**
 * Czech value parsers (architecture § 7.2): what numbers, dates, shares and
 * notice periods a quote states, so a field's value can be compared with
 * its own quote. Parsers return every reading of the text (a number written
 * with spaces may be one number or several), and a value is accepted when
 * it is one of them.
 */

/** "match_words": a date derived from words (do konce ledna 2027 → 2027-01-31). */
export type ValueCheck = "match" | "match_words" | "mismatch" | "judgement";

// ─── numbers ───────────────────────────────────────────────────────────────

const GROUP_SEP = "[   .]";
/** 1 250 000 · 1.250.000 · 1 562 318,70 · 3 200,- · 64,12 · 6412 */
const GROUPED = new RegExp(
  `(?<![\\d,])\\d{1,3}(?:${GROUP_SEP}\\d{3})+(?:,(?:\\d+|-{1,2}))?(?![\\d])`,
  "g",
);
const PLAIN = /(?<![\d])\d+(?:[,.]\d+)?(?![\d])/g;

function parseNumber(token: string): number | null {
  const cleaned = token.replace(/,-{1,2}$/, "").replace(/[   ]/g, "");
  // Czech: comma is the decimal mark; a dot followed by exactly three digits groups thousands.
  const normalised = /\.\d{3}(?:\.|,|$)/.test(cleaned)
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned.replace(",", ".");
  const value = Number(normalised);
  return Number.isFinite(value) ? value : null;
}

/** Every number the text states, in every grouping it can be read with. */
export function numbersIn(text: string): number[] {
  const out = new Set<number>();
  for (const pattern of [GROUPED, PLAIN]) {
    for (const match of text.matchAll(pattern)) {
      const value = parseNumber(match[0]);
      if (value !== null) out.add(value);
    }
  }
  return [...out];
}

const close = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

export function checkInteger(value: number, quote: string): ValueCheck {
  return numbersIn(quote).some((n) => n === value) ? "match" : "mismatch";
}

/** Money in CZK as stated (the field stores the amount; minor units are derived later). */
export function checkMoney(value: number, quote: string): ValueCheck {
  const numbers = numbersIn(quote);
  if (numbers.some((n) => close(n, value, 0.005))) return "match";
  // "1,24 mil. Kč", "850 tis. Kč"
  const folded = foldPlain(quote);
  for (const match of folded.matchAll(/(\d+(?:,\d+)?)\s*(mil|milion\w*|tis|tisic\w*)\b/g)) {
    const base = parseNumber(match[1] ?? "");
    const factor = (match[2] ?? "").startsWith("mil") ? 1_000_000 : 1_000;
    if (base !== null && close(base * factor, value, 0.5)) return "match";
  }
  return "mismatch";
}

/** A share 0–1: written as a percentage, a fraction a/b or "a z b" of votes. */
export function checkShare(value: number, quote: string): ValueCheck {
  const numbers = numbersIn(quote);
  if (numbers.some((n) => close(n, value * 100, 0.005) || close(n, value, 0.00005))) {
    return "match";
  }
  for (const a of numbers) {
    for (const b of numbers) {
      if (b > 0 && a < b && close(a / b, value, 0.00005)) return "match";
    }
  }
  return "mismatch";
}

// ─── dates ─────────────────────────────────────────────────────────────────

/** Genitive and nominative month names, folded (no diacritics). */
const MONTHS: [RegExp, number][] = [
  [/^(?:ledna|leden|lednu)$/, 1],
  [/^(?:unora|unor|unoru)$/, 2],
  [/^(?:brezna|brezen|breznu)$/, 3],
  [/^(?:dubna|duben|dubnu)$/, 4],
  [/^(?:kvetna|kveten|kvetnu)$/, 5],
  [/^(?:cervna|cerven|cervnu)$/, 6],
  [/^(?:cervence|cervenec|cervenci)$/, 7],
  [/^(?:srpna|srpen|srpnu)$/, 8],
  [/^(?:zari)$/, 9],
  [/^(?:rijna|rijen|rijnu)$/, 10],
  [/^(?:listopadu|listopad)$/, 11],
  [/^(?:prosince|prosinec|prosinci)$/, 12],
];
const MONTH_WORD =
  "(ledna|leden|lednu|unora|unor|unoru|brezna|brezen|breznu|dubna|duben|dubnu|kvetna|kveten|kvetnu|cervna|cerven|cervnu|cervence|cervenec|cervenci|srpna|srpen|srpnu|zari|rijna|rijen|rijnu|listopadu|listopad|prosince|prosinec|prosinci)";

const monthOf = (word: string): number | null =>
  MONTHS.find(([pattern]) => pattern.test(word))?.[1] ?? null;

function iso(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10);
}

const lastDay = (year: number, month: number): string | null =>
  iso(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate());

export interface DateReading {
  iso: string;
  /** Derived from words such as "do konce ledna 2027" rather than written out. */
  derived: boolean;
}

/** Every date the text states: 12. 11. 2026 · 12.11.2026 · 2026-11-12 · 15. prosince 2025 · do konce ledna 2027. */
export function datesIn(text: string): DateReading[] {
  const folded = foldPlain(text);
  const out = new Map<string, boolean>();
  const add = (value: string | null, derived: boolean) => {
    if (value && !(out.get(value) === false)) out.set(value, derived);
  };
  for (const m of folded.matchAll(/(?<!\d)(\d{1,2})\s?\.\s?(\d{1,2})\s?\.\s?(\d{4})(?!\d)/g)) {
    add(iso(Number(m[3]), Number(m[2]), Number(m[1])), false);
  }
  for (const m of folded.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    add(iso(Number(m[1]), Number(m[2]), Number(m[3])), false);
  }
  for (const m of folded.matchAll(
    new RegExp(`(?<!\\d)(\\d{1,2})\\s?\\.\\s?${MONTH_WORD}\\s+(\\d{4})`, "g"),
  )) {
    const month = monthOf(m[2] ?? "");
    if (month) add(iso(Number(m[3]), month, Number(m[1])), false);
  }
  for (const m of folded.matchAll(
    new RegExp(`\\bkonc(?:e|i|em)\\s+${MONTH_WORD}\\s+(\\d{4})`, "g"),
  )) {
    const month = monthOf(m[1] ?? "");
    if (month) add(lastDay(Number(m[2]), month), true);
  }
  for (const m of folded.matchAll(/\bkonc(?:e|i|em)\s+(?:roku\s+)?(\d{4})\b/g)) {
    add(iso(Number(m[1]), 12, 31), true);
  }
  return [...out].map(([value, derived]) => ({ iso: value, derived }));
}

export function checkDate(value: string, quote: string): ValueCheck {
  const reading = datesIn(quote).find((d) => d.iso === value);
  if (!reading) return "mismatch";
  return reading.derived ? "match_words" : "match";
}

// ─── periods ───────────────────────────────────────────────────────────────

const AMOUNT_WORDS: [RegExp, number][] = [
  [/^(?:jeden|jedna|jedno|jednoho|jedne|jednu)$/, 1],
  [/^(?:dva|dve|dvou|dvoj)$/, 2],
  [/^(?:tri|trech|troj)$/, 3],
  [/^(?:ctyri|ctyr|ctyrech)$/, 4],
  [/^(?:pet|peti)$/, 5],
  [/^(?:sest|sesti)$/, 6],
  [/^(?:dvanact|dvanacti)$/, 12],
];
const AMOUNT =
  "(\\d{1,3}|jeden|jedna|jedno|jednoho|jedne|jednu|dva|dve|dvou|dvoj|tri|trech|troj|ctyri|ctyr|ctyrech|pet|peti|sest|sesti|dvanact|dvanacti)";
const UNIT = "(den|dny|dnu|dni|denn\\w*|mesic\\w*|rok|roky|roku|let|rocn\\w*)";
const PERIOD = new RegExp(`(?<![a-z\\d])${AMOUNT}\\s*-?\\s*${UNIT}`, "g");

function unitOf(word: string): Period["unit"] {
  if (word.startsWith("mesic")) return "months";
  if (/^(?:rok|roky|roku|let|rocn)/.test(word)) return "years";
  return "days";
}

/** Notice periods: 3 měsíce · tříměsíční · 30 dnů · jednoho roku. */
export function periodsIn(text: string): Period[] {
  const out: Period[] = [];
  for (const m of foldPlain(text).matchAll(PERIOD)) {
    const word = m[1] ?? "";
    const amount = /^\d+$/.test(word)
      ? Number(word)
      : (AMOUNT_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? null);
    if (amount !== null && amount > 0) out.push({ amount, unit: unitOf(m[2] ?? "") });
  }
  return out;
}

export function checkPeriod(value: Period, quote: string): ValueCheck {
  return periodsIn(quote).some((p) => p.amount === value.amount && p.unit === value.unit)
    ? "match"
    : "mismatch";
}

// ─── tokens ────────────────────────────────────────────────────────────────

/**
 * A short value (a resolution number, an IČO) that the quote contains as a
 * whole token. Digits may be grouped with spaces in the text (287 41 633).
 */
export function checkToken(value: string, quote: string): ValueCheck {
  const needle = foldPlain(value);
  if (!needle) return "mismatch";
  const haystack = foldPlain(quote);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(?<![\\p{L}\\d])${escape(needle)}(?![\\p{L}\\d])`, "u").test(haystack)) {
    return "match";
  }
  if (/^\d+$/.test(needle)) {
    const joined = haystack.replace(/(?<=\d)[ ]+(?=\d)/g, "");
    if (new RegExp(`(?<!\\d)${needle}(?!\\d)`).test(joined)) return "match";
  }
  return "mismatch";
}

// ─── enums and booleans ────────────────────────────────────────────────────

/** Keyword rules: the first rule whose pattern matches decides; none ⇒ a judgement. */
type Rules = [string, RegExp][];

const OUTCOME_RULES: Rules = [
  ["rejected", /\bnebyl[oa]?\s+(?:prijat|schvalen)|\bneprijat|\bzamitnut/],
  ["adopted", /\bbyl[oa]?\s+(?:prijat|schvalen)|\bprijat[oa]?\b|\bschvalen[oa]?\b/],
];
const EQUIPMENT_RULES: Rules = [
  ["lightning_protection", /hromosvod|ochran\w* pred bleskem|jimac/],
  ["chimney", /spalin|komin/],
  ["fire_extinguishers", /hasic\w* pristroj/],
  ["fire_hydrants", /hydrant|pozarn\w* vod/],
  ["gas", /plyn/],
  ["lift", /vytah/],
  ["electrical", /elektr/],
];
const RESULT_RULES: Rules = [
  ["fail", /\bneni\s+schopn|\bnevyhovuj|\bnezpusobil/],
  ["pass", /\bbez\s+zavad|\bzadne\s+zavady|\bnebyly\s+zjisteny\s+(?:zadne\s+)?zavady/],
  ["pass_with_defects", /zavad|nedostat/],
  ["pass", /schopn\w*\s+bezpecneho\s+provozu|\bvyhovuje\b/],
];
const PRICE_PERIOD_RULES: Rules = [
  ["quarterly", /ctvrtletn/],
  ["yearly", /\brocne\b|\bza\s+rok\b|\bza\s+kalendarni\s+rok\b|\/\s*rok\b/],
  ["monthly", /\bmesicne\b|\bza\s+(?:kazdy\s+)?(?:kalendarni\s+)?mesic\b|\/\s*mesic\b/],
  ["one_off", /jednoraz/],
];
const VAT_RULES: Rules = [
  ["false", /\bbez\s+dph\b/],
  ["true", /\bvcetne\s+dph\b|\bs\s+dph\b/],
];
const RENEWAL_RULES: Rules = [
  ["false", /\bneprodluzuj|\bneobnovuj|\bzanika\s+uplynutim/],
  [
    "true",
    /automatick\w*\s+(?:prodlouz|prodluz|obnov)|\bprodluzuje\b|\bse\s+prodlouzi\b|\bobnovuje\b/,
  ],
];

const ENUM_RULES: Record<string, Rules> = {
  "resolution.outcome": OUTCOME_RULES,
  "inspection.equipment": EQUIPMENT_RULES,
  "inspection.result": RESULT_RULES,
  "contract.price_period": PRICE_PERIOD_RULES,
  "contract.vat_included": VAT_RULES,
  "contract.auto_renewal": RENEWAL_RULES,
};

/** The keyword reading of a quote for an enum or boolean field, or null. */
export function keywordReading(fieldKey: string, quote: string): string | null {
  const rules = ENUM_RULES[fieldKey];
  if (!rules) return null;
  const folded = foldPlain(quote);
  return rules.find(([, pattern]) => pattern.test(folded))?.[0] ?? null;
}

export function checkKeyword(fieldKey: string, value: FieldValue, quote: string): ValueCheck {
  const reading = keywordReading(fieldKey, quote);
  if (reading === null) return "judgement";
  return reading === String(value) ? "match" : "mismatch";
}
