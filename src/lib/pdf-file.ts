/**
 * Upload limits and the PDF magic-byte check (ADR 0007, threat model TB3 D),
 * shared by the upload dialog (an early, friendly answer) and the server
 * (the one that counts).
 */
export const PDF_MAX_BYTES = 20 * 1024 * 1024;
export const PDF_MAX_PAGES = 200;
export const PDF_CONTENT_TYPE = "application/pdf";

const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** True when the bytes start with the PDF header `%PDF-`. */
export function isPdfHeader(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((byte, i) => bytes[i] === byte);
}

/** A document title from an uploaded file name: no extension, collapsed spaces, ≤ 200 chars. */
export function titleFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_\s]+/g, " ")
    .trim();
  return (base || "Dokument").slice(0, 200);
}
