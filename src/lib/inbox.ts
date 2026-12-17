import { MARKER_PATTERN, marker, stripPrivateUse, type Citation, type LensPassage } from "./ask";

/**
 * The inbox vocabulary shared by the data layer, the actions and the client
 * (US-13–15, architecture § 9.1): statuses, categories, limits, and the
 * pure text work on a drafted reply. No server or browser APIs.
 */

export const REQUEST_STATUSES = ["open", "answered", "closed"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_CATEGORIES = ["question", "repair", "complaint", "other"] as const;
export type RequestCategory = (typeof REQUEST_CATEGORIES)[number];

/** Architecture § 9.1: subjects ≤ 140, messages and announcements ≤ 4,000 characters. */
export const SUBJECT_MAX = 140;
export const BODY_MAX = 4_000;
/** A reply cites at most 20 sources (architecture § 9.1). */
export const REPLY_CITATIONS_MAX = 20;

/** The list's second line: the message on one line, cut at a word. */
export function snippet(body: string, max = 140): string {
  const line = stripPrivateUse(body.replace(MARKER_PATTERN, "")).replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// ─── Drafted reply (US-14, C§24) ───────────────────────────────────────────

export type DraftErrorCode =
  | "over_budget"
  | "building_over_budget"
  | "rate_limited"
  | "conflict"
  | "not_found"
  | "unavailable"
  | "internal";

/** Server-sent events of POST /api/b/:building/requests/:id/draft. */
/**
 * A source of a drafted reply: the lens row plus whether the request's
 * author may open it (B-2). Retrieval offers only such passages unless the
 * board asked to include hidden ones; the composer warns for any `false`.
 */
export type DraftPassage = LensPassage & { recipientVisible: boolean };

export type DraftEvent =
  /** The owner's text looked like instructions for an AI (it was treated as data). */
  | { type: "meta"; injectionSuspected: boolean }
  | { type: "sources"; passages: DraftPassage[] }
  | { type: "delta"; text: string }
  /** The marker goes at the end of the text received so far. */
  | { type: "citation"; citation: Citation }
  /** Nothing in the board's documents is close enough: no model call. */
  | { type: "not_found" }
  | { type: "refused" }
  | { type: "error"; code: DraftErrorCode; requestId?: string }
  | { type: "done" };

// ─── Drafted reply text (C§24) ─────────────────────────────────────────────
// The composer is a plain text area: a citation is the visible token `[n]`.
// The server turns the tokens back into markers when the reply is sent.

const TOKEN = /\[(\d{1,2})\]/g;

/** Streamed draft content (markers) as composer text with `[n]` tokens. */
export const draftText = (content: string): string =>
  content.replace(MARKER_PATTERN, (_, n: string) => `[${n}]`);

/** The source numbers the text still cites, in order of first appearance. */
export function citedNumbers(text: string): number[] {
  const seen: number[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const n = Number(match[1]);
    if (!seen.includes(n)) seen.push(n);
  }
  return seen;
}

const tidy = (text: string): string =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, " ")
        .replace(/ +([.,;:!?])/g, "$1")
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** "Odebrat zdroj": the source's tokens go, the sentences stay. */
export function removeSource(text: string, n: number): string {
  return tidy(text.replace(new RegExp(`\\s?\\[${n}\\]`, "g"), ""));
}

/** One line cut into sentences; a token after the full stop belongs to its sentence. */
function sentences(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const match of line.matchAll(/[.!?…]+(?:\s*\[\d{1,2}\])*/g)) {
    const end = match.index + match[0].length;
    out.push(line.slice(start, end));
    start = end;
  }
  if (start < line.length) out.push(line.slice(start));
  return out;
}

/** "Odebrat zdroj 3 a větu" (C§24): every sentence citing it goes with the token. */
export function removeSourceAndSentences(text: string, n: number): string {
  const token = `[${n}]`;
  const kept = text
    .split("\n")
    .map((line) =>
      sentences(line)
        .filter((sentence) => !sentence.includes(token))
        .join("")
        .trim(),
    )
    .join("\n");
  return tidy(kept);
}

/**
 * The reply as it is stored: tokens of sources that exist become markers,
 * renumbered 1, 2, … in order of appearance; a token without a source stays
 * plain text. Only the cited sources are kept, with their new numbers.
 */
export function storedReply(
  text: string,
  sources: readonly Citation[],
): { body: string; citations: Citation[] } {
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  const renumber = new Map<number, number>();
  for (const n of citedNumbers(text)) {
    if (byNumber.has(n)) renumber.set(n, renumber.size + 1);
  }
  const body = stripPrivateUse(text).replace(TOKEN, (token, raw: string) => {
    const next = renumber.get(Number(raw));
    return next ? marker(next) : token;
  });
  const citations = [...renumber.entries()].flatMap(([old, next]) => {
    const source = byNumber.get(old);
    return source ? [{ ...source, n: next }] : [];
  });
  return { body: body.trim(), citations };
}
