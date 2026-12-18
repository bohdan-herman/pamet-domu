import { describe, expect, it } from "vitest";
import {
  extractPdfText,
  isScannedPage,
  stripPageFurniture,
  withTimeout,
} from "@/server/ingest/pdf-text";
import { textPdf } from "../../../scripts/lib/text-pdf.ts";

describe("extractPdfText", () => {
  it("returns the text of every page in order", async () => {
    const result = await extractPdfText(
      textPdf([["Stanovy spolecenstvi vlastniku"], ["Clanek 2 Organy spolecenstvi"]]),
    );
    expect(result).toEqual({
      ok: true,
      pages: ["Stanovy spolecenstvi vlastniku", "Clanek 2 Organy spolecenstvi"],
    });
  });

  it("leaves the caller's buffer intact", async () => {
    const bytes = textPdf([["abc"]]);
    const before = bytes.length;
    await extractPdfText(bytes);
    expect(bytes.length).toBe(before);
  });

  it("reports bytes that are not a PDF as unreadable", async () => {
    expect(await extractPdfText(new TextEncoder().encode("%PDF-1.4 broken"))).toEqual({
      ok: false,
      code: "unreadable",
    });
  });
});

describe("isScannedPage", () => {
  it("treats a page with fewer than 20 letters as a scan", () => {
    expect(isScannedPage("")).toBe(true);
    expect(isScannedPage("12 / 2026 — 3.")).toBe(true);
    expect(isScannedPage("Zápis ze shromáždění vlastníků")).toBe(false);
  });
});

describe("withTimeout", () => {
  it("returns the result or 'timeout'", async () => {
    expect(await withTimeout(Promise.resolve(1), 50)).toBe(1);
    expect(await withTimeout(new Promise(() => undefined), 5)).toBe("timeout");
  });
});

describe("stripPageFurniture (design review M8, B-4)", () => {
  const MARK = "SYNTETICKÝ DOKUMENT – vytvořeno pro demo";

  it("drops the seed's watermark header and its '· n / N' footer from every page", () => {
    const pages = [
      `Zpráva o revizi\n1. Identifikace\nObjekt bytový dům\n${MARK}\n${MARK} · 1 / 2`,
      `6. Termíny\nPříští revize 12. 11. 2029.\n${MARK}\n${MARK} · 2 / 2`,
    ];
    expect(stripPageFurniture(pages)).toEqual([
      "Zpráva o revizi\n1. Identifikace\nObjekt bytový dům",
      "6. Termíny\nPříští revize 12. 11. 2029.",
    ]);
  });

  it("drops them from a one-page document too (the header echoes the footer)", () => {
    expect(
      stripPageFurniture([`Smlouva o dílo\nCena 9 438 Kč.\n${MARK}\n${MARK} · 1 / 1`]),
    ).toEqual(["Smlouva o dílo\nCena 9 438 Kč."]);
  });

  it("drops running headers and page numbers at the top as well", () => {
    const pages = [
      "SVJ U Tří lip\nStrana 1 z 3\nČl. 1",
      "SVJ U Tří lip\n- 2 -\nČl. 2",
      "SVJ U Tří lip\n3\nČl. 3",
    ];
    expect(stripPageFurniture(pages)).toEqual(["Čl. 1", "Čl. 2", "Čl. 3"]);
  });

  it("keeps a numbered heading that starts every page", () => {
    const pages = ["Čl. 1\nVlastníci", "Čl. 2\nVýbor", "Čl. 3\nFond oprav"];
    expect(stripPageFurniture(pages)).toEqual(pages);
  });

  it("keeps content: years, amounts, vote counts and lines inside the page", () => {
    const pages = [
      `Usnesení č. 3\n${MARK}\nHlasovalo 6 z 10\n2026`,
      "Cena celkem – 9438\nPodíl 1/2 na jednotce",
    ];
    expect(stripPageFurniture(pages)).toEqual(pages);
  });

  it("leaves a single page without page furniture unchanged", () => {
    expect(stripPageFurniture(["Stanovy\nČl. 1"])).toEqual(["Stanovy\nČl. 1"]);
  });
});
