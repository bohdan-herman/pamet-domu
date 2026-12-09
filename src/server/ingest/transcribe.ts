import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { callStructured, type BudgetLimits } from "@/server/ai/structured";
import {
  TRANSCRIBE_PAGES_PER_CALL,
  TRANSCRIBE_PROMPT_VERSION,
  TRANSCRIBE_SYSTEM,
  Transcription,
  transcribeUserTurn,
} from "@/server/ai/prompts/transcribe.v1";
import type { Viewer } from "@/server/db/rls";
import { base64 } from "@/server/platform/crypto";
import type { Logger } from "@/server/platform/logger";

/** At most this many scanned pages are transcribed per document (cost cap). */
export const MAX_TRANSCRIBED_PAGES = 40;

export interface TranscribeInput {
  claude: Anthropic;
  model: string;
  viewer: Viewer;
  buildingId: string;
  limits: BudgetLimits;
  documentId: string;
  contentVersion: number;
  /** The step's attempt: a retried step reserves (and is charged) again. */
  attempt: number;
  pdf: Uint8Array;
  pageNumbers: number[];
  deadline: number;
}

/**
 * AI transcription of scanned pages (architecture § 7.1): four pages per
 * request, the PDF as a document block. Stops at the cost cap, the step's
 * deadline or the first failed call; pages left out keep their (empty)
 * text layer. Returns page number → text.
 */
export async function transcribePages(
  input: TranscribeInput,
  log: Logger,
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const wanted = input.pageNumbers.slice(0, MAX_TRANSCRIBED_PAGES);
  const data = base64(input.pdf);
  for (let i = 0; i < wanted.length; i += TRANSCRIBE_PAGES_PER_CALL) {
    if (Date.now() > input.deadline) break;
    const batch = wanted.slice(i, i + TRANSCRIBE_PAGES_PER_CALL);
    const outcome = await callStructured(
      input.claude,
      input.viewer,
      input.buildingId,
      input.limits,
      {
        purpose: "transcribe",
        model: input.model,
        promptVersion: TRANSCRIBE_PROMPT_VERSION,
        idempotencyKey: `transcribe:${input.documentId}:v${input.contentVersion}:a${input.attempt}:p${batch.join(",")}`,
        system: TRANSCRIBE_SYSTEM,
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data } },
          { type: "text", text: transcribeUserTurn(batch) },
        ],
        schema: Transcription,
      },
      log,
    );
    if (!outcome.ok) {
      log.warn("ingest.transcribe.stopped", { reason: outcome.reason });
      break;
    }
    for (const page of outcome.value.pages) {
      if (batch.includes(page.page)) result.set(page.page, page.text.trim());
    }
  }
  return result;
}
