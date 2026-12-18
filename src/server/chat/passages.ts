import "server-only";
import type { RetrievedPassage } from "@/server/dal/retrieval";

/**
 * A retrieved passage cut into the blocks the model cites (its paragraphs),
 * each located on its page: a citation of blocks [start, end) becomes a page
 * and character offsets in that page's text, which the viewer highlights.
 * Pure.
 */
export interface PassageBlock {
  text: string;
  page: number;
  charStart: number;
  charEnd: number;
}

export interface PreparedPassage {
  passage: RetrievedPassage;
  /** The source the model sees and cites back: `pd://chunk/<id>`. */
  source: string;
  title: string;
  blocks: PassageBlock[];
}

export const sourceOf = (chunkId: string): string => `pd://chunk/${chunkId}`;

/**
 * Paragraphs of the chunk, found in order in its pages' texts. The chunker
 * cut them verbatim from those texts, so each is found; if a page text is
 * missing, the block falls back to the chunk's own start.
 */
export function blocksOf(passage: RetrievedPassage): PassageBlock[] {
  const paragraphs = passage.text.split(/\n\n+/).filter((p) => p.trim() !== "");
  const pages = passage.pageTexts ?? [];
  let pageIndex = 0;
  let cursor = passage.charStart;
  return paragraphs.map((text) => {
    for (let i = pageIndex; i < pages.length; i++) {
      const found = (pages[i] ?? "").indexOf(text, i === pageIndex ? cursor : 0);
      if (found >= 0) {
        pageIndex = i;
        cursor = found + text.length;
        return {
          text,
          page: passage.pageFrom + i,
          charStart: found,
          charEnd: found + text.length,
        };
      }
    }
    return {
      text,
      page: passage.pageFrom,
      charStart: passage.charStart,
      charEnd: passage.charStart + text.length,
    };
  });
}

/**
 * The title the model sees for a passage: document, section and page, and
 * "superseded" for a replaced rule (the prompt tells it what that means).
 */
export function passageTitle(passage: RetrievedPassage, page: number): string {
  const parts = [passage.title, passage.heading, `p. ${page}`].filter(Boolean);
  return `${parts.join(" · ")}${passage.superseded ? " (superseded)" : ""}`;
}

export function preparePassages(passages: RetrievedPassage[]): PreparedPassage[] {
  return passages.map((passage) => {
    const blocks = blocksOf(passage);
    return {
      passage,
      source: sourceOf(passage.chunkId),
      title: passageTitle(passage, blocks[0]?.page ?? passage.pageFrom),
      blocks,
    };
  });
}
