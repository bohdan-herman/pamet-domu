import { describe, expect, it } from "vitest";
import { isPdfHeader, titleFromFileName } from "@/lib/pdf-file";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("isPdfHeader (magic bytes, TB3 D)", () => {
  it("accepts %PDF- at the start only", () => {
    expect(isPdfHeader(bytes("%PDF-1.7\n"))).toBe(true);
    expect(isPdfHeader(bytes(" %PDF-1.7"))).toBe(false);
    expect(isPdfHeader(bytes("<html>%PDF-"))).toBe(false);
    expect(isPdfHeader(bytes("%PDF"))).toBe(false);
    expect(isPdfHeader(new Uint8Array())).toBe(false);
  });
});

describe("titleFromFileName", () => {
  it("drops the extension and tidies separators", () => {
    expect(titleFromFileName("Zápis_shromáždění  2024.PDF")).toBe("Zápis shromáždění 2024");
  });

  it("falls back to a generic title and caps the length", () => {
    expect(titleFromFileName(".pdf")).toBe("Dokument");
    expect(titleFromFileName(`${"a".repeat(300)}.pdf`)).toHaveLength(200);
  });
});
