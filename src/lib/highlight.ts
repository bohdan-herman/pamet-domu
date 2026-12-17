/**
 * Which text items of a PDF page make up a cited passage (C§22.6): pure, so
 * the viewer only draws boxes. Both sides are compared folded (whitespace
 * collapsed, case ignored), since the stored page text and pdf.js text
 * items differ in spacing and line breaks. If the whole quote is not found,
 * its first 80 characters are tried; then 40-character windows starting at
 * each of the quote's first words, so a quote that begins with text pdf.js
 * orders elsewhere (a rotated watermark, a running header) still finds its
 * body (design review M8, M-1): the window whose match runs longest along
 * the quote wins, and the marked range is that run.
 */
const fold = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

const WINDOW = 40;
const MAX_ANCHORS = 40;

/** Candidate anchors: [text to find, characters of the quote before it]. */
function anchors(target: string): [string, number][] {
  const out: [string, number][] = [
    [target, 0],
    [target.slice(0, 80).trimEnd(), 0],
  ];
  let at = 0;
  for (let i = 0; i < MAX_ANCHORS && at < target.length - WINDOW / 2; i++) {
    const window = target.slice(at, at + WINDOW).trimEnd();
    if (window.length >= WINDOW / 2) out.push([window, at]);
    const next = target.indexOf(" ", at + 1);
    if (next < 0) break;
    at = next + 1;
  }
  return out;
}

/** How many characters of `a` and `b` agree from the start. */
function agree(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

export function matchItems(items: readonly string[], quote: string): number[] {
  // Each item's folded text and where it starts in the joined page text.
  let joined = "";
  const starts: number[] = [];
  for (const item of items) {
    starts.push(joined.length);
    joined += `${fold(item)} `;
  }
  const target = fold(quote);
  if (target === "") return [];
  let best: { from: number; to: number } | null = null;
  for (const [candidate, offset] of anchors(target)) {
    const from = joined.indexOf(candidate);
    if (from < 0) continue;
    if (offset === 0 && candidate.length >= Math.min(80, target.length)) {
      // The whole quote or its start: the range is the quote's length.
      best = { from, to: from + Math.max(candidate.length, target.length) };
      break;
    }
    const run = agree(target.slice(offset), joined.slice(from));
    if (!best || run > best.to - best.from) best = { from, to: from + run };
  }
  if (!best) return [];
  const { from, to } = best;
  const hits: number[] = [];
  items.forEach((item, index) => {
    const start = starts[index] ?? 0;
    const end = start + fold(item).length;
    if (end > from && start < to && fold(item) !== "") hits.push(index);
  });
  return hits;
}
