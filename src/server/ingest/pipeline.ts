import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { PDF_MAX_BYTES } from "@/lib/pdf-file";
import { callStructured, type BudgetLimits } from "@/server/ai/structured";
import {
  Classification,
  CLASSIFY_PROMPT_VERSION,
  CLASSIFY_SYSTEM,
  classifyByRules,
  classifyUserTurn,
} from "@/server/ai/prompts/classify.v1";
import {
  claimStep,
  failStep,
  loadPages,
  loadSourceFile,
  releaseStep,
  saveChunks,
  saveClassification,
  saveTextLayer,
} from "@/server/dal/ingest";
import type { Viewer } from "@/server/db/rls";
import { sha256BytesHex, sha256Hex } from "@/server/platform/crypto";
import type { Logger } from "@/server/platform/logger";
import type { IngestMessage, IngestStepName } from "@/server/queue/messages";
import { toVectorLiteral, type Embedder } from "@/server/retrieval/embed";
import { readObject } from "@/server/storage/r2";
import { chunkPages } from "./chunker";
import { deriveStep, extractStep, recheckStep } from "./extraction-steps";
import {
  permanent,
  STEP_BUDGET_MS,
  transient,
  type Claimed,
  type StepBody,
  type StepResult,
} from "./step";
import { goldExtractor, type Extractor } from "./extractor";
import { injectionSignals } from "./injection";
import { extractPdfText, isScannedPage, withTimeout } from "./pdf-text";
import { transcribePages } from "./transcribe";

export { STEP_BUDGET_MS } from "./step";
const CLASSIFY_PAGES = 2;
const CLASSIFY_MAX_CHARS = 12_000;

export interface PipelineDeps {
  bucket: R2Bucket;
  enqueue: (message: IngestMessage) => Promise<void>;
  embed: Embedder;
  /** Null when CLAUDE_MODE is off: classification falls back to rules, no transcription. */
  claude: Anthropic | null;
  transcribe: boolean;
  models: { classify: string; transcribe: string; extract: string };
  /** Pass 1 and 2 of extraction (M4): Claude, the seed gold labels, or a test script. */
  extractor: Extractor;
  /** M4.8: extraction of a large upload goes through the Message Batches API. */
  extractBatch: boolean;
  limits: BudgetLimits;
  log: Logger;
}

export type StepOutcome = "done" | "skipped" | "retry" | "failed";

/**
 * Runs one ingestion step as the uploader, under RLS (architecture § 7.1):
 * claim → work → store the result and queue the next step in the same
 * transaction as the step's completion → send the next message. A lost send
 * leaves the next step `pending`, which the reclaim job re-sends.
 */
export async function runIngestStep(
  message: IngestMessage,
  deps: PipelineDeps,
): Promise<StepOutcome> {
  const viewer: Viewer = { userId: message.actorUserId };
  const log = deps.log.child({ documentId: message.documentId, step: message.step });
  const claim = await claimStep(viewer, message, message.runId);
  if (!claim.claimed) {
    log.info("ingest.step.skipped", { reason: claim.reason });
    return claim.reason === "exhausted" ? "failed" : "skipped";
  }

  const step: Claimed = {
    documentId: message.documentId,
    contentVersion: message.contentVersion,
    step: message.step,
    stepId: claim.stepId,
    attempt: claim.attempts,
    buildingId: claim.buildingId,
    viewer,
    message,
  };
  const nextRunId = crypto.randomUUID();
  let result: StepResult;
  try {
    const run = STEPS[message.step];
    result = await run(step, nextRunId, claim.demoCopy ? offlineDeps(deps) : deps, log);
  } catch (error) {
    log.error("ingest.step.crashed", { error });
    result = transient("internal");
  }

  if (!result.ok) {
    if (result.transient) {
      await releaseStep(viewer, step.stepId, result.code);
      log.warn("ingest.step.retry", { code: result.code, attempt: step.attempt });
      return "retry";
    }
    await failStep(viewer, step.stepId, step.documentId, result.code);
    log.warn("ingest.step.failed", { code: result.code });
    return "failed";
  }

  if (result.next) {
    await deps.enqueue({ ...message, step: result.next, runId: nextRunId });
  }
  log.info("ingest.step.done", { attempt: step.attempt, next: result.next });
  return "done";
}

/**
 * Uploads inside a visitor's demo copy never reach Claude (security review
 * M1): classification by rules, no transcription, and the seed corpus's
 * gold labels for extraction (any other file reaches review with no
 * fields) — exactly the CLAUDE_MODE=off path. Embeddings stay on.
 */
const offlineDeps = (deps: PipelineDeps): PipelineDeps => ({
  ...deps,
  claude: null,
  transcribe: false,
  extractor: goldExtractor,
  extractBatch: false,
});

// ─── text ──────────────────────────────────────────────────────────────────

const textStep: StepBody = async (step, nextRunId, deps, log) => {
  const deadline = Date.now() + STEP_BUDGET_MS;
  const file = await loadSourceFile(step.viewer, step.documentId);
  if (!file) return permanent("document_gone");
  const bytes = await readObject(deps.bucket, file.fileKey);
  if (!bytes) return permanent("file_missing");
  if (bytes.length !== file.sizeBytes || bytes.length > PDF_MAX_BYTES) {
    return permanent("size_mismatch");
  }
  // The client declared the hash at upload; the server-side one decides (ADR 0007).
  if ((await sha256BytesHex(bytes)) !== file.fileSha256) return permanent("checksum_mismatch");

  const parsed = await withTimeout(extractPdfText(bytes), STEP_BUDGET_MS / 2);
  if (parsed === "timeout") return transient("time_budget");
  if (!parsed.ok) return permanent(parsed.code);

  const pages = parsed.pages.map((text, index) => ({
    pageNo: index + 1,
    text,
    source: "pdf_text" as "pdf_text" | "ai_transcription",
  }));
  const scanned = pages.filter((page) => isScannedPage(page.text)).map((page) => page.pageNo);
  if (scanned.length > 0 && deps.claude && deps.transcribe) {
    const transcribed = await transcribePages(
      {
        claude: deps.claude,
        model: deps.models.transcribe,
        viewer: step.viewer,
        buildingId: step.buildingId,
        limits: deps.limits,
        documentId: step.documentId,
        contentVersion: step.contentVersion,
        attempt: step.attempt,
        pdf: bytes,
        pageNumbers: scanned,
        deadline,
      },
      log,
    );
    for (const page of pages) {
      const text = transcribed.get(page.pageNo);
      if (text !== undefined) Object.assign(page, { text, source: "ai_transcription" });
    }
  }
  if (pages.length === 0 || pages.every((page) => isScannedPage(page.text))) {
    return permanent("no_text_layer");
  }

  const signals = new Set(pages.flatMap((page) => injectionSignals(page.text)));
  if (signals.size > 0) log.warn("ingest.suspicious_content", { rules: [...signals] });
  await saveTextLayer(
    step.viewer,
    step.stepId,
    { ...step, runId: nextRunId },
    { pages, suspicious: signals.size > 0 },
  );
  return { ok: true, next: "classify" };
};

// ─── classify ──────────────────────────────────────────────────────────────

const classifyStep: StepBody = async (step, nextRunId, deps, log) => {
  const pages = await loadPages(step.viewer, step.documentId, CLASSIFY_PAGES);
  const text = pages
    .map((page) => `<page n="${page.pageNo}">\n${page.text}\n</page>`)
    .join("\n")
    .slice(0, CLASSIFY_MAX_CHARS);

  let classification = classifyByRules(text);
  if (deps.claude) {
    const outcome = await callStructured(
      deps.claude,
      step.viewer,
      step.buildingId,
      deps.limits,
      {
        purpose: "classify",
        model: deps.models.classify,
        promptVersion: CLASSIFY_PROMPT_VERSION,
        idempotencyKey: `classify:${step.documentId}:v${step.contentVersion}:a${step.attempt}`,
        system: CLASSIFY_SYSTEM,
        content: classifyUserTurn(text),
        schema: Classification,
      },
      log,
    );
    if (outcome.ok) classification = outcome.value;
    else if (outcome.reason === "transient") return transient("ai_unavailable");
    else log.info("ingest.classify.rules", { reason: outcome.reason });
  }
  await saveClassification(step.viewer, step.stepId, { ...step, runId: nextRunId }, classification);
  return { ok: true, next: "chunk_embed" };
};

// ─── chunk_embed ───────────────────────────────────────────────────────────

const chunkEmbedStep: StepBody = async (step, nextRunId, deps, log) => {
  const pages = await loadPages(step.viewer, step.documentId);
  const chunks = chunkPages(pages);
  let vectors: number[][];
  try {
    vectors = await deps.embed(
      chunks.map((chunk) => (chunk.heading ? `${chunk.heading}\n` : "") + chunk.text),
    );
  } catch (error) {
    log.warn("ingest.embed.error", { error });
    return transient("embedding_failed");
  }
  const embedded = await Promise.all(
    chunks.map(async (chunk, index) => ({
      ...chunk,
      contentHash: await sha256Hex(chunk.text),
      embedding: toVectorLiteral(vectors[index] ?? []),
    })),
  );
  if (embedded.some((chunk) => chunk.embedding === "[]")) return transient("embedding_failed");
  await saveChunks(step.viewer, step.stepId, { ...step, runId: nextRunId }, embedded);
  log.info("ingest.chunks", { count: embedded.length });
  return { ok: true, next: "extract" };
};

const STEPS: Record<IngestStepName, StepBody> = {
  text: textStep,
  classify: classifyStep,
  chunk_embed: chunkEmbedStep,
  extract: extractStep,
  recheck: recheckStep,
  derive: deriveStep,
};
