import { extractText } from "unpdf";
import { describe, expect, it } from "vitest";
import { fillerPages, textPdf } from "../../../scripts/lib/text-pdf.ts";

describe("textPdf", () => {
  it("writes a 20-page PDF that pdf.js reads page by page", async () => {
    const pages = fillerPages(20);
    const bytes = textPdf(pages);
    expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe("%PDF-1.4");
    expect(bytes.length).toBeLessThan(90 * 1024); // fits a queue message

    const { totalPages, text } = await extractText(bytes);
    expect(totalPages).toBe(20);
    expect(text[0]).toContain(pages[0]?.[0]);
    expect(text[19]).toContain(pages[19]?.[55]);
  });

  it("escapes PDF string delimiters", async () => {
    const { text } = await extractText(textPdf([["a (b) c\\d"]]));
    expect(text[0]).toBe("a (b) c\\d");
  });
});
