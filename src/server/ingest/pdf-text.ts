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
    return {
      ok: true,
      pages: stripPageFurniture(text.map((page) => page.replace(/\r\n?/g, "\n").trim())),
    };
  } catch {
    return { ok: false, code: "unreadable" };
  } finally {
    await pdf.cleanup();
  }
}

// ─── Page furniture ────────────────────────────────────────────────────────
// Running headers, footers and page numbers are not content: they fill
// quotes, retrieval passages and extraction evidence with noise (design
// review M8, B-4: the seed's watermark and its "· 2 / 2" footer printed under
// every source). They are dropped from the edges of each page only, so the
// body text and its offsets stay as the PDF has them.

/** Lines looked at on each edge of a page when finding running lines. */
const EDGE_LINES = 3;
/** A page-number token: "2 / 5", "Strana 2 z 5", "Page 2 of 5", "s. 2". */
const PAGE_TOKEN = String.raw`(?:(?:strana|page|s\.)\s*\d{1,4}(?:\s*(?:z|of|\/)\s*\d{1,4})?|\d{1,4}\s*\/\s*\d{1,4})`;
/**
 * The whole line is a page number ("2 / 5", "- 2 -", "12"; three digits at
 * most, so a year is never taken), or "<running text> · <page token>".
 */
const PAGE_LINE = new RegExp(
  String.raw`^(?:(?:(?<prefix>.{1,100}?)\s+[·•|–—-]\s+)?${PAGE_TOKEN}|[-–]?\s*\d{1,3}\s*[-–]?)$`,
  "iu",
);

/**
 * Digits count: a page's own heading ("Čl. 5" on one page, "Čl. 6" on the
 * next) is not a running line; numbered footers are page lines instead.
 */
const lineKey = (line: string): string => line.replace(/\s+/g, " ").trim().toLowerCase();

function edgeKeys(page: string): Set<string> {
  const lines = page
    .split("\n")
    .map(lineKey)
    .filter((key) => key !== "");
  return new Set([...lines.slice(0, EDGE_LINES), ...lines.slice(-EDGE_LINES)]);
}

/**
 * Drops running lines (the same text at the edge of at least
 * half the pages of a document of two or more pages), page-number lines and
 * a running header repeated in front of a page number (the footer
 * "<header> · n / N") from the top and bottom of every page. Pure.
 */
export function stripPageFurniture(pages: string[]): string[] {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const key of edgeKeys(page)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const threshold = Math.max(2, Math.ceil(pages.length / 2));
  const running = new Set([...counts].filter(([, n]) => n >= threshold).map(([key]) => key));

  return pages.map((page) => {
    const lines = page.split("\n");
    const echoes = new Set<string>();
    for (const line of [...lines.slice(0, EDGE_LINES), ...lines.slice(-EDGE_LINES)]) {
      const prefix = PAGE_LINE.exec(line.trim())?.groups?.prefix;
      if (prefix) echoes.add(lineKey(prefix));
    }
    const furniture = (line: string): boolean => {
      const key = lineKey(line);
      return key === "" || running.has(key) || echoes.has(key) || PAGE_LINE.test(line.trim());
    };
    let first = 0;
    let last = lines.length - 1;
    while (first <= last && furniture(lines[first] ?? "")) first++;
    while (last >= first && furniture(lines[last] ?? "")) last--;
    return lines.slice(first, last + 1).join("\n");
  });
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
