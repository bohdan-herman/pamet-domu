import { randomUUID } from "node:crypto";
import type { RetrievedPassage } from "@/server/dal/retrieval";

/** A retrieved passage with sensible defaults (unit tests of the chat). */
export function passage(patch: Partial<RetrievedPassage> = {}): RetrievedPassage {
  return {
    chunkId: randomUUID(),
    documentId: randomUUID(),
    title: "Stanovy",
    docType: "bylaws",
    documentDate: "2015-06-18",
    visibility: "owners",
    unitId: null,
    unitLabel: null,
    published: true,
    superseded: false,
    pageFrom: 3,
    pageTo: 3,
    charStart: 3,
    charEnd: 10,
    heading: "Čl. 14",
    text: "A para.",
    pageTexts: ["xx A para. yy"],
    similarity: 0.8,
    ftsRank: 0.1,
    score: 0.03,
    ...patch,
  };
}
