import "server-only";
import type { Citation, LensPassage } from "@/lib/ask";
import type { PreparedPassage } from "./passages";

/** A citation as the model returns it (`search_result_location`). */
export interface ModelCitation {
  searchResultIndex: number;
  source: string;
  /** Blocks [start, end) of that search result. */
  startBlockIndex: number;
  endBlockIndex: number;
}

/**
 * Turns the model's citations into numbered sources (C§22.4). A citation is
 * accepted only if it points at a passage of this answer's retrieved set,
 * by index and by source alike, and at blocks that exist: the model cannot
 * cite, or make us quote, anything the asker was not shown. Each passage
 * gets one number, in order of first citation; the quote is our own copy of
 * the cited blocks, never text the model wrote.
 */
export function createCitationMapper(prepared: PreparedPassage[]) {
  const byChunk = new Map<string, Citation>();

  return {
    /** The numbered citation, or null if it does not point into the retrieved set. */
    map(cited: ModelCitation): { citation: Citation; isNew: boolean } | null {
      const target = prepared[cited.searchResultIndex];
      if (!target || target.source !== cited.source) return null;
      const start = cited.startBlockIndex;
      const end = Math.min(cited.endBlockIndex, target.blocks.length);
      const first = target.blocks[start];
      if (!first || end <= start) return null;

      const known = byChunk.get(target.passage.chunkId);
      if (known) return { citation: known, isNew: false };

      const onPage = target.blocks.slice(start, end).filter((b) => b.page === first.page);
      const last = onPage.at(-1) ?? first;
      const { passage } = target;
      const citation: Citation = {
        n: byChunk.size + 1,
        chunkId: passage.chunkId,
        documentId: passage.documentId,
        title: passage.title,
        documentDate: passage.documentDate,
        heading: passage.heading,
        page: first.page,
        charStart: first.charStart,
        charEnd: last.charEnd,
        quote: onPage.map((b) => b.text).join("\n\n"),
        visibility: passage.visibility,
        unitLabel: passage.unitLabel,
        superseded: passage.superseded,
        revoked: false,
      };
      byChunk.set(passage.chunkId, citation);
      return { citation, isNew: true };
    },
    all(): Citation[] {
      return [...byChunk.values()];
    },
  };
}

/** The permission lens (C§22.7): what the model was given, never the text. */
export function lensOf(prepared: PreparedPassage[], citations: Citation[]): LensPassage[] {
  const cited = new Map(citations.map((c) => [c.chunkId, c.n]));
  return prepared.map(({ passage, blocks }, index) => ({
    rank: index + 1,
    chunkId: passage.chunkId,
    documentId: passage.documentId,
    title: passage.title,
    page: blocks[0]?.page ?? passage.pageFrom,
    heading: passage.heading,
    visibility: passage.visibility,
    unitLabel: passage.unitLabel,
    superseded: passage.superseded,
    cited: cited.get(passage.chunkId) ?? null,
  }));
}
