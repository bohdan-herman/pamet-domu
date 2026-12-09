/**
 * Which text items of a PDF page make up a cited passage (C§22.6): pure, so
 * the viewer only draws boxes. Both sides are compared folded (whitespace
 * collapsed, case ignored), since the stored page text and pdf.js text
 * items differ in spacing and line breaks. If the whole quote is not found,
 * its first 80 characters are tried, so a long passage still gets a start.
 */
const fold = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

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
  for (const candidate of [target, target.slice(0, 80).trimEnd()]) {
    const from = joined.indexOf(candidate);
    if (from < 0) continue;
    const to = from + candidate.length;
    const hits: number[] = [];
    items.forEach((item, index) => {
      const start = starts[index] ?? 0;
      const end = start + fold(item).length;
      if (end > from && start < to && fold(item) !== "") hits.push(index);
    });
    return hits;
  }
  return [];
}
