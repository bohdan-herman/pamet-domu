import "server-only";

/**
 * Text normalisation for matching quotes (architecture § 7.2): Unicode NFC,
 * one kind of quotes and dashes, no soft hyphens, no hyphenation at a line
 * break, whitespace collapsed to single spaces; `fold` also lowercases (Czech
 * rules; diacritics stay). Every output character remembers the range of the
 * input it came from, so a match in normalised text maps back to offsets in
 * the original page text, which the viewer highlights.
 */
export interface Normalized {
  text: string;
  /** starts[i] / ends[i]: input range of output character i. */
  starts: number[];
  ends: number[];
}

const QUOTES: Record<string, string> = {
  "„": '"',
  "“": '"',
  "”": '"',
  "«": '"',
  "»": '"',
  "″": '"',
  "‚": "'",
  "‘": "'",
  "’": "'",
  "′": "'",
  "`": "'",
};
const DASH = /[‐-―−]/u;
const SPACE = /\s/u;
const SOFT_HYPHEN = "­";
/** A hyphen ending a line before a lowercase letter splits one word. */
const HYPHENATION = /-[ \t]*\r?\n[ \t]*(?=\p{Ll})/gu;
/** A base character with its combining marks: the unit NFC composes. */
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;

function hyphenationRanges(input: string): [number, number][] {
  return [...input.matchAll(HYPHENATION)].map((m) => [m.index, m.index + m[0].length]);
}

export function normalize(input: string, fold: boolean): Normalized {
  const out: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const skipped = hyphenationRanges(input);
  let skip = 0;
  let lastWasSpace = true; // no leading space

  for (const match of input.matchAll(CLUSTER)) {
    const start = match.index;
    const end = start + match[0].length;
    while (skip < skipped.length && (skipped[skip]?.[1] ?? 0) <= start) skip++;
    const range = skipped[skip];
    if (range && start >= range[0] && start < range[1]) continue;

    let unit = match[0].normalize("NFC");
    if (unit === SOFT_HYPHEN) continue;
    if (SPACE.test(unit)) {
      if (lastWasSpace) continue;
      unit = " ";
    } else {
      unit = QUOTES[unit] ?? (DASH.test(unit) ? "-" : unit);
      if (fold) unit = unit.toLocaleLowerCase("cs");
    }
    // Per UTF-16 unit, so offsets line up with String.prototype.indexOf.
    for (let i = 0; i < unit.length; i++) {
      out.push(unit.charAt(i));
      starts.push(start);
      ends.push(end);
    }
    lastWasSpace = unit === " ";
  }
  if (out[out.length - 1] === " ") {
    out.pop();
    starts.pop();
    ends.pop();
  }
  return { text: out.join(""), starts, ends };
}

/** Normalised text only (for needles: quotes and values). */
export const normalizeText = (input: string, fold: boolean): string => normalize(input, fold).text;

/** Plain folding for keyword rules: lowercase, no diacritics, single spaces. */
export function foldPlain(input: string): string {
  return normalizeText(input, true)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}
