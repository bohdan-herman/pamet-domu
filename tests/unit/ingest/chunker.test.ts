import { describe, expect, it } from "vitest";
import { chunkPages, estimateTokens, MAX_TOKENS, MIN_TOKENS } from "@/server/ingest/chunker";

const sentence = (n: number) => `Věta číslo ${n} popisuje povinnosti vlastníků jednotek v domě. `;
const paragraph = (sentences: number, from = 0) =>
  Array.from({ length: sentences }, (_, i) => sentence(from + i))
    .join("")
    .trim();

describe("chunkPages (ADR 0009)", () => {
  it("returns nothing for empty pages", () => {
    expect(
      chunkPages([
        { pageNo: 1, text: "" },
        { pageNo: 2, text: "  \n\n " },
      ]),
    ).toEqual([]);
  });

  it("keeps a short document in one chunk with its page and offsets", () => {
    const text = "Čl. 1\nZákladní ustanovení\n\nSpolečenství vlastníků jednotek.";
    const [chunk, ...rest] = chunkPages([{ pageNo: 1, text }]);
    expect(rest).toEqual([]);
    expect(chunk).toMatchObject({
      ordinal: 0,
      pageFrom: 1,
      pageTo: 1,
      charStart: 0,
      heading: "Čl. 1",
    });
    expect(chunk?.charEnd).toBe(text.length);
  });

  it("starts a new chunk at an article once the current one is big enough", () => {
    const body = paragraph(30); // ≈ 480 tokens
    const pages = [
      { pageNo: 1, text: `Čl. 1 Úvod\n\n${body}\n\nČl. 2 Orgány\n\n${body}` },
      { pageNo: 2, text: `§ 3 Hlasování\n\n${body}` },
    ];
    const chunks = chunkPages(pages);
    expect(chunks.map((c) => c.heading)).toEqual(["Čl. 1 Úvod", "Čl. 2 Orgány", "§ 3 Hlasování"]);
    expect(chunks.map((c) => c.ordinal)).toEqual([0, 1, 2]);
    expect(chunks[2]).toMatchObject({ pageFrom: 2, pageTo: 2, charStart: 0 });
  });

  it("packs small sections together up to the minimum", () => {
    const pages = [
      {
        pageNo: 1,
        text: ["Bod 1 Zahájení", "Bod 2 Volba předsedy", "Bod 3 Rozpočet"].join("\n\n"),
      },
    ];
    const chunks = chunkPages(pages);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.heading).toBe("Bod 1 Zahájení");
  });

  it("splits a long paragraph at sentence ends and stays under the maximum", () => {
    const chunks = chunkPages([{ pageNo: 4, text: paragraph(250) }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(MAX_TOKENS);
      expect(chunk.text.endsWith(".")).toBe(true);
    }
    expect(chunks.slice(0, -1).every((c) => c.tokenCount >= MIN_TOKENS)).toBe(true);
  });

  it("records offsets that point at the chunk's text in its pages", () => {
    const text = `${paragraph(40)}\n\nČl. 7 Náklady\n\n${paragraph(40, 100)}`;
    for (const chunk of chunkPages([{ pageNo: 1, text }])) {
      const slice = text.slice(chunk.charStart, chunk.charEnd);
      expect(slice.startsWith(chunk.text.slice(0, 30))).toBe(true);
      expect(slice.endsWith(chunk.text.slice(-30))).toBe(true);
    }
  });

  it("spans pages and sorts them by number", () => {
    const chunks = chunkPages([
      { pageNo: 2, text: "Pokračování textu na druhé straně." },
      { pageNo: 1, text: "Začátek smlouvy o dílo." },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ pageFrom: 1, pageTo: 2 });
    expect(chunks[0]?.text.startsWith("Začátek")).toBe(true);
  });

  it("is deterministic", () => {
    const pages = [{ pageNo: 1, text: `Čl. 1\n\n${paragraph(120)}` }];
    expect(chunkPages(pages)).toEqual(chunkPages(pages));
  });

  it("estimates about four characters a token", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});
