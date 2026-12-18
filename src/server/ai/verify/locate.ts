import "server-only";
import { normalize, normalizeText, type Normalized } from "./normalize";

/**
 * Finds a quote in the page texts (architecture § 7.2): exactly on the page
 * the model named → after normalisation there → across the break to the
 * next page (running headers and footers dropped) → on a neighbouring page
 * (≤ 2 away). The result carries offsets in the original text of the page
 * where the quote starts; a quote that runs onto the next page is
 * highlighted to the end of its first page.
 */
export interface PageText {
  pageNo: number;
  text: string;
}

export type LocateMethod = "exact" | "normalized" | "relocated";

export interface Location {
  method: LocateMethod;
  page: number;
  start: number;
  end: number;
}

/** A needle shorter than this matches too much to count as evidence. */
const MIN_NEEDLE = 3;
const NEIGHBOURS = [-1, 1, -2, 2];
const ELLIPSIS = /^(?:\.{3}|…)\s*|\s*(?:\.{3}|…)$/gu;
const WRAPPING_QUOTES = /^["'„“”‚‘’«»]+|["'„“”‚‘’«»]+$/gu;

/** The model sometimes wraps a quote in quotation marks or elides its ends. */
export function cleanQuote(quote: string): string {
  return quote.trim().replace(WRAPPING_QUOTES, "").replace(ELLIPSIS, "").trim();
}

interface Indexed {
  pageNo: number;
  text: string;
  folded: Normalized;
  /** Input range of the page body without its running header and footer lines. */
  body: [number, number];
}

/** Lines repeated on most pages (digits ignored): headers, footers, watermarks. */
function runningLines(pages: PageText[]): Set<string> {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const lines = new Set(
      page.text
        .split(/\r?\n/)
        .map((line) => line.replace(/\d+/g, "#").trim())
        .filter(Boolean),
    );
    for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const threshold = Math.max(2, Math.ceil(pages.length / 2));
  return new Set([...counts].filter(([, n]) => n >= threshold).map(([line]) => line));
}

function bodyRange(text: string, running: Set<string>): [number, number] {
  const lines = text.split(/(?<=\n)/);
  const key = (line: string) => line.replace(/\d+/g, "#").trim();
  let start = 0;
  let end = text.length;
  let first = 0;
  let last = lines.length - 1;
  while (
    first <= last &&
    (key(lines[first] ?? "") === "" || running.has(key(lines[first] ?? "")))
  ) {
    start += (lines[first] ?? "").length;
    first++;
  }
  while (last >= first && (key(lines[last] ?? "") === "" || running.has(key(lines[last] ?? "")))) {
    end -= (lines[last] ?? "").length;
    last--;
  }
  return [start, Math.max(start, end)];
}

export class PageIndex {
  private readonly pages = new Map<number, Indexed>();

  constructor(pages: PageText[]) {
    const running = pages.length > 1 ? runningLines(pages) : new Set<string>();
    for (const page of pages) {
      this.pages.set(page.pageNo, {
        pageNo: page.pageNo,
        text: page.text,
        folded: normalize(page.text, true),
        body: bodyRange(page.text, running),
      });
    }
  }

  textOf(pageNo: number): string | null {
    return this.pages.get(pageNo)?.text ?? null;
  }

  slice(location: Location): string {
    return this.textOf(location.page)?.slice(location.start, location.end) ?? "";
  }

  locate(rawQuote: string, pageNo: number): Location | null {
    const quote = cleanQuote(rawQuote);
    const needle = normalizeText(quote, true);
    if (needle.length < MIN_NEEDLE) return null;

    const page = this.pages.get(pageNo);
    if (page) {
      const exact = quote.length > 0 ? page.text.indexOf(quote) : -1;
      if (exact >= 0) {
        return { method: "exact", page: pageNo, start: exact, end: exact + quote.length };
      }
      const found = this.inPage(page, needle);
      if (found) return { method: "normalized", ...found };
      const spanning = this.acrossBreak(pageNo, needle);
      if (spanning) return { method: "normalized", ...spanning };
    }
    for (const delta of NEIGHBOURS) {
      const other = this.pages.get(pageNo + delta);
      const found = other ? this.inPage(other, needle) : null;
      if (found) return { method: "relocated", ...found };
    }
    for (const delta of NEIGHBOURS) {
      const spanning = this.acrossBreak(pageNo + delta, needle);
      if (spanning) return { method: "relocated", ...spanning };
    }
    return null;
  }

  private inPage(page: Indexed, needle: string): Omit<Location, "method"> | null {
    const at = page.folded.text.indexOf(needle);
    if (at < 0) return null;
    return {
      page: page.pageNo,
      start: page.folded.starts[at] ?? 0,
      end: page.folded.ends[at + needle.length - 1] ?? page.text.length,
    };
  }

  /** The quote starts on `pageNo` and continues on the next page. */
  private acrossBreak(pageNo: number, needle: string): Omit<Location, "method"> | null {
    const first = this.pages.get(pageNo);
    const second = this.pages.get(pageNo + 1);
    if (!first || !second) return null;
    const tail = first.text.slice(first.body[0], first.body[1]);
    const head = second.text.slice(second.body[0], second.body[1]);
    const joined = normalize(`${tail}\n${head}`, true);
    const at = joined.text.indexOf(needle);
    if (at < 0) return null;
    const start = joined.starts[at] ?? 0;
    if (start >= tail.length) return null; // entirely on the next page: not a break
    return { page: pageNo, start: first.body[0] + start, end: first.body[1] };
  }
}
