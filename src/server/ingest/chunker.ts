import "server-only";

/**
 * Structure-aware chunking (ADR 0009): a new section starts at an article
 * (`Čl. 5`, `Článek V`, `§ 12`), a resolution (`Usnesení č. 3`), an agenda
 * item (`Bod 4`) or a numbered clause (`4. Cena`); otherwise paragraphs.
 * Small sections are packed together up to the target size, large ones split
 * at paragraphs (and long paragraphs at sentences), so a chunk holds about
 * 300–800 tokens, stays within one document and keeps its pages and offsets.
 * Pure and deterministic: the same pages always give the same chunks.
 */
export interface PageText {
  pageNo: number;
  text: string;
}

export interface Chunk {
  ordinal: number;
  pageFrom: number;
  pageTo: number;
  /** Offset of the first character in the text of `pageFrom`. */
  charStart: number;
  /** Offset after the last character in the text of `pageTo`. */
  charEnd: number;
  heading: string | null;
  text: string;
  tokenCount: number;
}

export const MIN_TOKENS = 300;
export const MAX_TOKENS = 800;

const HEADING =
  /^(?:Čl(?:\.|ánek)\s*[0-9IVXLC]+\b|§\s*\d+|Usnesení\b|Bod\s+(?:č\.\s*)?\d+\b|\d{1,2}\.\s+\p{Lu})/u;

/** A rough token estimate for Czech and English text (≈ 4 characters a token). */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

interface Block {
  pageNo: number;
  start: number;
  end: number;
  text: string;
  heading: string | null;
}

function blocksOf(page: PageText): Block[] {
  const blocks: Block[] = [];
  const paragraph = /\S[\s\S]*?(?=\n\s*\n|$)/g;
  for (const match of page.text.matchAll(paragraph)) {
    const text = match[0].trimEnd();
    const start = match.index;
    const firstLine = text.split("\n", 1)[0]?.trim() ?? "";
    const heading = HEADING.test(firstLine) ? firstLine.slice(0, 200) : null;
    blocks.push(
      ...splitLong({ pageNo: page.pageNo, start, end: start + text.length, text, heading }),
    );
  }
  return blocks;
}

/** Splits a block longer than MAX_TOKENS at sentence ends (or hard, as a last resort). */
function splitLong(block: Block): Block[] {
  const maxChars = MAX_TOKENS * 4;
  if (block.text.length <= maxChars) return [block];
  const parts: Block[] = [];
  let from = 0;
  while (from < block.text.length) {
    let to = Math.min(from + maxChars, block.text.length);
    if (to < block.text.length) {
      const sentenceEnd = block.text.lastIndexOf(". ", to);
      if (sentenceEnd > from + maxChars / 2) to = sentenceEnd + 1;
    }
    const text = block.text.slice(from, to);
    parts.push({
      pageNo: block.pageNo,
      start: block.start + from,
      end: block.start + to,
      text: text.trim(),
      heading: from === 0 ? block.heading : null,
    });
    from = to;
    while (from < block.text.length && /\s/.test(block.text.charAt(from))) from++;
  }
  return parts.filter((part) => part.text !== "");
}

/** Groups blocks into sections: a heading opens a new one. */
function sectionsOf(blocks: Block[]): Block[][] {
  const sections: Block[][] = [];
  for (const block of blocks) {
    const current = sections.at(-1);
    if (!current || block.heading !== null) sections.push([block]);
    else current.push(block);
  }
  return sections;
}

export function chunkPages(pages: PageText[]): Chunk[] {
  const blocks = [...pages].sort((a, b) => a.pageNo - b.pageNo).flatMap(blocksOf);
  const chunks: Chunk[] = [];
  let pending: Block[] = [];

  const tokensOf = (list: Block[]) => estimateTokens(list.map((b) => b.text).join("\n\n"));
  const flush = () => {
    const first = pending[0];
    const last = pending.at(-1);
    if (!first || !last) return;
    const text = pending.map((b) => b.text).join("\n\n");
    chunks.push({
      ordinal: chunks.length,
      pageFrom: first.pageNo,
      pageTo: last.pageNo,
      charStart: first.start,
      charEnd: last.end,
      heading: pending.find((b) => b.heading !== null)?.heading ?? null,
      text,
      tokenCount: estimateTokens(text),
    });
    pending = [];
  };

  for (const section of sectionsOf(blocks)) {
    // A section that would overflow the chunk starts a new one, unless the
    // chunk is still below the minimum (then it is packed and split below).
    if (pending.length > 0 && tokensOf([...pending, ...section]) > MAX_TOKENS) {
      if (tokensOf(pending) >= MIN_TOKENS) flush();
    }
    for (const block of section) {
      if (pending.length > 0 && tokensOf([...pending, block]) > MAX_TOKENS) flush();
      pending.push(block);
    }
    if (tokensOf(pending) >= MIN_TOKENS) flush();
  }
  flush();
  return chunks;
}
