import { describe, expect, it } from "vitest";
import {
  droppedSources,
  markerEdit,
  markerSpans,
  orphanMarkers,
  restoreMarkers,
  widenToMarkers,
} from "@/lib/reply-markers";

const TEXT = "Domovní řád 2023.[1] Klid je od 22 h.[2]";
const END_1 = TEXT.indexOf("[1]") + 3;

describe("markerSpans", () => {
  it("finds every [n] with its range", () => {
    expect(markerSpans(TEXT)).toEqual([
      { n: 1, start: 17, end: 20 },
      { n: 2, start: TEXT.length - 3, end: TEXT.length },
    ]);
  });
});

describe("markerEdit: atomic markers (verdict b, condition 1)", () => {
  it("selects the marker on the first Backspace after it", () => {
    expect(markerEdit(TEXT, { start: END_1, end: END_1 }, "deleteContentBackward", null)).toEqual({
      kind: "select",
      start: 17,
      end: 20,
    });
  });

  it("deletes the selected marker whole on the second press", () => {
    expect(markerEdit(TEXT, { start: 17, end: 20 }, "deleteContentBackward", null)).toEqual({
      kind: "allow",
    });
  });

  it("selects the marker on Delete before it, and from inside it", () => {
    expect(markerEdit(TEXT, { start: 17, end: 17 }, "deleteContentForward", null)).toEqual({
      kind: "select",
      start: 17,
      end: 20,
    });
    expect(markerEdit(TEXT, { start: 18, end: 18 }, "deleteContentBackward", null)).toEqual({
      kind: "select",
      start: 17,
      end: 20,
    });
  });

  it("leaves plain deletions alone", () => {
    expect(markerEdit(TEXT, { start: 5, end: 5 }, "deleteContentBackward", null)).toEqual({
      kind: "allow",
    });
    // Delete before the marker's "[" from the left side is plain text.
    expect(markerEdit(TEXT, { start: 16, end: 16 }, "deleteContentBackward", null)).toEqual({
      kind: "allow",
    });
  });

  it("widens a deletion that cuts a marker to the whole marker", () => {
    expect(markerEdit(TEXT, { start: 10, end: 19 }, "deleteContentBackward", null)).toEqual({
      kind: "replace",
      text: "Domovní řá Klid je od 22 h.[2]",
      caret: 10,
    });
  });

  it("refuses typing inside a marker, allows it next to one", () => {
    expect(markerEdit(TEXT, { start: 18, end: 18 }, "insertText", "5")).toEqual({ kind: "block" });
    expect(markerEdit(TEXT, { start: 17, end: 17 }, "insertText", " ")).toEqual({ kind: "allow" });
    expect(markerEdit(TEXT, { start: 20, end: 20 }, "insertText", " ")).toEqual({ kind: "allow" });
  });

  it("replaces a selection that cuts a marker as if the whole marker was selected", () => {
    expect(markerEdit(TEXT, { start: 18, end: 22 }, "insertText", "x")).toEqual({
      kind: "replace",
      text: "Domovní řád 2023.xlid je od 22 h.[2]",
      caret: 18,
    });
  });
});

describe("widenToMarkers", () => {
  it("does not move edges outside markers", () => {
    expect(widenToMarkers(TEXT, 2, 5)).toEqual({ start: 2, end: 5 });
  });
});

describe("orphanMarkers (condition 3)", () => {
  it("flags numbers without a source and broken markers", () => {
    expect(orphanMarkers("A.[1] B.[4] C.[2", [1, 2])).toEqual(["[4]", "[2"]);
    expect(orphanMarkers(TEXT, [1, 2])).toEqual([]);
  });
});

describe("droppedSources and restoreMarkers (condition 2)", () => {
  it("reports a source whose last marker an edit removed", () => {
    expect(droppedSources(TEXT, "Domovní řád 2023. Klid je od 22 h.[2]")).toEqual([1]);
    expect(droppedSources("A.[1] B.[1]", "A. B.[1]")).toEqual([]);
  });

  it("restores the text from before the edit when nothing changed since", () => {
    const after = "Domovní řád 2023. Klid je od 22 h.[2]";
    expect(restoreMarkers(TEXT, after, after, 1)).toBe(TEXT);
  });

  it("puts the marker back where it was after later edits, never inside another marker", () => {
    const after = "Domovní řád 2023. Klid je od 22 h.[2]";
    expect(restoreMarkers(TEXT, after, `${after} Díky.`, 1)).toBe(
      "Domovní řád 2023.[1] Klid je od 22 h.[2] Díky.",
    );
    expect(restoreMarkers("ab[1]", "ab", "[2]", 1)).toBe("[1][2]");
  });
});
