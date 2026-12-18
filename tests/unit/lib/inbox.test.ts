import { describe, expect, it } from "vitest";
import { marker, type Citation } from "@/lib/ask";
import {
  citedNumbers,
  draftText,
  removeSource,
  removeSourceAndSentences,
  snippet,
  storedReply,
} from "@/lib/inbox";

const source = (n: number): Citation => ({
  n,
  chunkId: `00000000-0000-4000-8000-00000000000${n}`,
  documentId: `00000000-0000-4000-9000-00000000000${n}`,
  title: `Doc ${n}`,
  documentDate: null,
  heading: null,
  page: 1,
  charStart: 0,
  charEnd: 5,
  quote: "quote",
  visibility: "owners",
  unitLabel: null,
  superseded: false,
  revoked: false,
});

describe("snippet", () => {
  it("keeps one line and cuts at a word", () => {
    expect(snippet("Dobrý den,\n\nchci se zeptat")).toBe("Dobrý den, chci se zeptat");
    expect(snippet("slovo ".repeat(40), 20)).toBe("slovo slovo slovo…");
  });

  it("drops private-use characters", () => {
    expect(snippet(`Ano.${marker(1)}`)).toBe("Ano.");
  });
});

describe("draft text", () => {
  it("shows markers as [n] tokens and lists them in order", () => {
    const text = draftText(`Stačí.${marker(2)} Jen firma.${marker(1)}${marker(2)}`);
    expect(text).toBe("Stačí.[2] Jen firma.[1][2]");
    expect(citedNumbers(text)).toEqual([2, 1]);
  });

  it("removes a source's tokens and keeps the sentences", () => {
    expect(removeSource("Stačí.[1] Jen firma [2] s oprávněním.[1]", 1)).toBe(
      "Stačí. Jen firma [2] s oprávněním.",
    );
  });

  it("removes every sentence citing a source, across paragraphs", () => {
    const text =
      "Dobrý den,\n\nano, stačí.[1] Výbor řeší stížnost na hluk.[3] Zvolte tichý provoz.\n\nS pozdravem[3]";
    expect(removeSourceAndSentences(text, 3)).toBe(
      "Dobrý den,\n\nano, stačí.[1] Zvolte tichý provoz.",
    );
  });

  it("does not take [13] for [1]", () => {
    expect(removeSource("A.[13] B.[1]", 1)).toBe("A.[13] B.");
  });
});

describe("storedReply", () => {
  it("renumbers the cited sources in order and drops the rest", () => {
    const { body, citations } = storedReply("Stačí.[3] Firma.[1][3] Jinak [9].", [
      source(1),
      source(2),
      source(3),
    ]);
    expect(body).toBe(`Stačí.${marker(1)} Firma.${marker(2)}${marker(1)} Jinak [9].`);
    expect(citations.map((c) => [c.n, c.chunkId])).toEqual([
      [1, source(3).chunkId],
      [2, source(1).chunkId],
    ]);
  });

  it("cannot be handed a forged marker", () => {
    const { body, citations } = storedReply(`Text${marker(1)}`, [source(1)]);
    expect(body).toBe("Text1");
    expect(citations).toEqual([]);
  });
});
