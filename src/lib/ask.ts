import type { Visibility } from "./documents";

/**
 * The Ask vocabulary shared by the chat route, the data layer and the
 * client (architecture § 7.3, § 9.2): what a passage, a citation and a
 * stream event look like. Pure: no server or browser APIs.
 */

/** Questions are 1–2,000 characters (ADR 0008 input caps). */
export const QUESTION_MAX = 2_000;
/** A conversation holds at most 12 questions, then a new one is suggested. */
export const TURN_CAP = 12;

/** One retrieved passage as the permission lens shows it: never its text. */
export interface LensPassage {
  rank: number;
  chunkId: string;
  documentId: string;
  title: string;
  page: number;
  heading: string | null;
  visibility: Visibility;
  unitLabel: string | null;
  superseded: boolean;
  /** The marker number when the answer cites it, else null. */
  cited: number | null;
}

/** One numbered source of an answer (C§22.4–22.6). */
export interface Citation {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  documentDate: string | null; // ISO date
  heading: string | null;
  page: number;
  /** Offsets of the cited text on `page` (document_pages.text). */
  charStart: number;
  charEnd: number;
  /** The cited text, verbatim from the passage; null once revoked (AC18). */
  quote: string | null;
  visibility: Visibility;
  unitLabel: string | null;
  superseded: boolean;
  /** The reader may no longer see this source. */
  revoked: boolean;
}

export type AskErrorCode =
  | "over_budget"
  | "building_over_budget"
  | "rate_limited"
  | "conversation_full"
  | "conflict"
  | "not_found"
  | "unavailable"
  | "internal";

/** Server-sent events of POST /api/chat (architecture § 9.2). */
export type AskEvent =
  | { type: "meta"; conversationId: string; questionId: string; searchedDocuments: number }
  | { type: "sources"; passages: LensPassage[] }
  | { type: "delta"; text: string }
  /** The marker goes at the end of the text received so far. */
  | { type: "citation"; citation: Citation }
  | { type: "not_found" }
  | { type: "refused" }
  | { type: "error"; code: AskErrorCode; retryAfter?: number; requestId?: string }
  | { type: "done"; answerId: string };

/**
 * Citation markers live in the stored answer as private-use characters
 * around the number: the renderer turns them into chips, and the model's
 * own private-use characters are removed first, so it cannot forge one.
 */
const MARKER_OPEN = "\uE000";
const MARKER_CLOSE = "\uE001";
export const MARKER_PATTERN = /\uE000(\d{1,2})\uE001/g;

export const marker = (n: number): string => `${MARKER_OPEN}${n}${MARKER_CLOSE}`;

/** Model text without private-use characters (no forged markers). */
export const stripPrivateUse = (text: string): string => text.replace(/[\uE000-\uF8FF]/g, "");

/** The answer as plain text: markers become `[n]` (copy, history for the model). */
export const plainAnswer = (content: string, keepMarkers = true): string =>
  content.replace(MARKER_PATTERN, (_, n: string) => (keepMarkers ? `[${n}]` : ""));

/** The conversation title: the first question on one line, at most 140 characters. */
export function conversationTitle(question: string): string {
  const line = question.replace(/\s+/g, " ").trim();
  return line.length <= 140 ? line : `${line.slice(0, 139).trimEnd()}…`;
}

/**
 * How many questions an allowance buys at the typical answer's estimate:
 * the meter's "5 of 6 questions" (C§22.1).
 */
export function questionsLeft(
  limitMicroUsd: number,
  usedMicroUsd: number,
  estimateMicroUsd: number,
): { left: number; total: number } {
  const total = Math.floor(limitMicroUsd / estimateMicroUsd);
  const left = Math.max(0, Math.floor((limitMicroUsd - usedMicroUsd) / estimateMicroUsd));
  return { left: Math.min(left, total), total };
}
