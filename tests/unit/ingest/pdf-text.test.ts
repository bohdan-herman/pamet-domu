import { describe, expect, it } from "vitest";
import { extractPdfText, isScannedPage, withTimeout } from "@/server/ingest/pdf-text";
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
