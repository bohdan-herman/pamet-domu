/**
 * Document vocabulary shared by the server and the drive UI: types,
 * audiences, statuses and the six stages of the ingestion tracker (C§18).
 */
export const DOC_TYPES = [
  "bylaws",
  "house_rules",
  "assembly_minutes",
  "board_minutes",
  "contract",
  "inspection_report",
  "annual_accounts",
  "insurance_policy",
  "legal_text",
  "letter",
  "other",
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const VISIBILITIES = ["board", "owners", "unit"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export type DocStatus = "uploading" | "uploaded" | "processing" | "review" | "ready" | "failed";

/** Nahráno · Čtení textu · Rozpoznání · Indexace · Vytěžení · Ke kontrole */
export const STAGES = ["uploaded", "text", "classify", "index", "extract", "review"] as const;
export type Stage = (typeof STAGES)[number];

export interface StepState {
  step: string;
  status: string;
}

export interface StageState {
  /** Index into STAGES of the stage in progress (or failed, or the last one). */
  current: number;
  failed: boolean;
  /** Every stage is done: the document waits for review or is ready. */
  complete: boolean;
}

/** The stage a step belongs to (shown while it runs or when it fails). */
const STEP_STAGE: Record<string, number> = {
  text: 1,
  classify: 2,
  chunk_embed: 3,
  extract: 4,
  recheck: 4,
  derive: 4,
};
/** The stage reached once a step is done: extraction ends only with derive. */
const DONE_STAGE: Record<string, number> = {
  text: 2,
  classify: 3,
  chunk_embed: 4,
  extract: 4,
  recheck: 4,
  derive: 5,
};

/**
 * Where a document is in the tracker (C§18). Extraction (stage 5) covers
 * pass 1, the citation recheck and deriving the registers (M4); review and
 * ready documents have finished every stage.
 */
export function stageOf(status: DocStatus, steps: StepState[]): StageState {
  if (status === "review" || status === "ready") {
    return { current: STAGES.length - 1, failed: false, complete: true };
  }
  if (status === "uploading") return { current: 0, failed: false, complete: false };
  const failedStep = steps.find((s) => s.status === "failed");
  if (status === "failed") {
    return {
      current: failedStep ? (STEP_STAGE[failedStep.step] ?? 0) : 0,
      failed: true,
      complete: false,
    };
  }
  const reached = steps
    .filter((s) => s.status === "done" || s.status === "skipped")
    .map((s) => DONE_STAGE[s.step] ?? 1);
  return { current: Math.max(1, ...reached), failed: false, complete: false };
}

/** Polling stops once processing has finished one way or the other. */
export const isProcessing = (status: DocStatus): boolean =>
  status === "uploaded" || status === "processing";
