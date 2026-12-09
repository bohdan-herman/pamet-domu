import "server-only";
import { PDF_MAX_PAGES } from "@/lib/pdf-file";

export type PdfTextResult =
  | { ok: true; pages: string[] }
  | { ok: false; code: "encrypted" | "unreadable" | "too_many_pages" };

/** A page with fewer letters than this has no usable text layer (a scan). */
const MIN_LETTERS = 20;

export const isScannedPage = (text: string): boolean =>
  (text.match(/\p{L}/gu)?.length ?? 0) < MIN_LETTERS;

/**
 * Text per page with unpdf (ADR 0002, D1), loaded on demand so it is not in
 * the request path of other routes. pdf.js may detach the buffer it is
 * given, so it receives a copy.
 */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfTextResult> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(bytes.slice());
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, code: name === "PasswordException" ? "encrypted" : "unreadable" };
  }
  try {
    if (pdf.numPages > PDF_MAX_PAGES) return { ok: false, code: "too_many_pages" };
    const { text } = await extractText(pdf, { mergePages: false });
    return { ok: true, pages: text.map((page) => page.replace(/\r\n?/g, "\n").trim()) };
  } catch {
    return { ok: false, code: "unreadable" };
  } finally {
    await pdf.cleanup();
  }
}

/** Rejects after `ms`, so one step stays within its time budget. */
export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
