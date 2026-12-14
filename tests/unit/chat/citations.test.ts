// M3.3: a passage becomes the blocks the model cites, each located on its
// page; a citation is accepted only if it points into this answer's
// retrieved set, and the quote is always our copy of the cited blocks.
import { describe, expect, it } from "vitest";
import { createCitationMapper, lensOf } from "@/server/chat/citations";
import { blocksOf, passageTitle, preparePassages, sourceOf } from "@/server/chat/passages";
import { passage } from "./fixtures";

describe("blocksOf", () => {
  it("locates each paragraph on its page, across a page break", () => {
    const p = passage({
      text: "A para.\n\nB para.",
      pageFrom: 3,
      pageTo: 4,
      charStart: 3,
      pageTexts: ["xx A para. yy", "B para. zz"],
    });
    expect(blocksOf(p)).toEqual([
      { text: "A para.", page: 3, charStart: 3, charEnd: 10 },
      { text: "B para.", page: 4, charStart: 0, charEnd: 7 },
    ]);
  });

  it("falls back to the chunk's own start when a page text is missing", () => {
    const p = passage({ text: "Lost.", pageTexts: null, pageFrom: 2, charStart: 40 });
    expect(blocksOf(p)).toEqual([{ text: "Lost.", page: 2, charStart: 40, charEnd: 45 }]);
  });
});

describe("passageTitle", () => {
  it("names the document, section and page, and labels a superseded rule", () => {
    expect(passageTitle(passage({ superseded: true }), 2)).toBe(
      "Stanovy · Čl. 14 · p. 2 (superseded)",
    );
    expect(passageTitle(passage({ heading: null }), 5)).toBe("Stanovy · p. 5");
  });

  it("gives the model an opaque source per chunk", () => {
    const [prepared] = preparePassages([passage({ chunkId: "c-1" })]);
    expect(prepared?.source).toBe(sourceOf("c-1"));
    expect(sourceOf("c-1")).toBe("pd://chunk/c-1");
  });
});

describe("createCitationMapper", () => {
  const first = passage({
    text: "A para.\n\nB para.",
    pageTo: 4,
    pageTexts: ["xx A para. yy", "B para. zz"],
  });
  const second = passage({
    title: "Domovní řád",
    heading: null,
    text: "C para.",
    charStart: 0,
    pageTexts: ["C para."],
  });
  const prepared = preparePassages([first, second]);
  const at = (index: number, start = 0, end = 1, source = prepared[index]?.source ?? "") => ({
    searchResultIndex: index,
    source,
    startBlockIndex: start,
    endBlockIndex: end,
  });

  it("numbers sources in order of first citation, one number per passage", () => {
    const mapper = createCitationMapper(prepared);
    const one = mapper.map(at(1));
    expect(one).toMatchObject({ isNew: true, citation: { n: 1, chunkId: second.chunkId } });
    const two = mapper.map(at(0));
    expect(two).toMatchObject({ isNew: true, citation: { n: 2, chunkId: first.chunkId } });
    expect(mapper.map(at(1))).toMatchObject({ isNew: false, citation: { n: 1 } });
    expect(mapper.all().map((c) => c.n)).toEqual([1, 2]);
  });

  it("quotes our copy of the cited blocks on the first cited page, with its offsets", () => {
    const mapper = createCitationMapper(prepared);
    // Blocks 0–1 span pages 3 and 4: the citation stays on page 3.
    expect(mapper.map(at(0, 0, 2))?.citation).toMatchObject({
      page: 3,
      charStart: 3,
      charEnd: 10,
      quote: "A para.",
      title: "Stanovy",
      heading: "Čl. 14",
      visibility: "owners",
      revoked: false,
    });
  });

  it("clips the end to the blocks that exist", () => {
    const mapper = createCitationMapper(prepared);
    expect(mapper.map(at(1, 0, 99))?.citation.quote).toBe("C para.");
  });

  it.each([
    ["an index outside the retrieved set", at(5)],
    ["a source that does not match the index", at(0, 0, 1, "pd://chunk/forged")],
    ["a source of another passage", at(0, 0, 1, prepared[1]?.source)],
    ["a block that does not exist", at(1, 3, 4)],
    ["an empty range", at(0, 1, 1)],
  ])("refuses %s", (_, cited) => {
    const mapper = createCitationMapper(prepared);
    expect(mapper.map(cited)).toBeNull();
    expect(mapper.all()).toEqual([]);
  });
});

describe("lensOf (the permission lens)", () => {
  it("lists every passage the model was given with its rank and marker, never its text", () => {
    const secret = passage({ text: "Board-only text.", pageTexts: null, visibility: "board" });
    const shown = passage({ text: "Owners text.", pageTexts: null });
    const prepared = preparePassages([secret, shown]);
    const mapper = createCitationMapper(prepared);
    const cited = mapper.map({
      searchResultIndex: 1,
      source: prepared[1]?.source ?? "",
      startBlockIndex: 0,
      endBlockIndex: 1,
    });
    const lens = lensOf(prepared, cited ? [cited.citation] : []);
    expect(lens.map((l) => [l.rank, l.visibility, l.cited])).toEqual([
      [1, "board", null],
      [2, "owners", 1],
    ]);
    expect(JSON.stringify(lens)).not.toContain("text.");
  });
});
