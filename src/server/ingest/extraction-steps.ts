import "server-only";
import { FAMILY_OF, isFieldKey } from "@/lib/extraction";
import { sourceBlocks } from "@/server/ai/recheck";
import { flattenFields } from "@/server/ai/schemas/extraction";
import { PageIndex, verifyField, verifyFields, type VerifiedField } from "@/server/ai/verify";
import { countExtractingDocuments, queueBatchItem } from "@/server/dal/batch";
import {
  finishDerive,
  loadExtractionInput,
  loadUnverified,
  saveExtraction,
  saveRecheck,
  type RecheckUpdate,
} from "@/server/dal/extraction";
import { permanent, STEP_BUDGET_MS, transient, type StepBody } from "./step";

/** Pass 2 covers at most this many fields per document; the rest go to the board as they are. */
export const MAX_RECHECKS = 12;
/** M4.8: from this many documents in extraction at once, pass 1 goes through Message Batches. */
export const BATCH_THRESHOLD = 5;

/** Failures of pass 1 that leave the document usable for answers, with no fields. */
const SOFT_FAILURES = new Set(["over_budget", "refusal", "truncated", "invalid_output", "failed"]);

// ─── extract: pass 1 + deterministic verification ──────────────────────────

export const extractStep: StepBody = async (step, nextRunId, deps, log) => {
  const input = await loadExtractionInput(step.viewer, step.documentId);
  if (!input) return permanent("document_gone");
  const next = { ...step, runId: nextRunId };
  const family = FAMILY_OF[input.docType];
  if (!family) {
    // Bylaws, house rules, letters…: no fields, straight to review (04-screens § 8).
    await saveExtraction(
      step.viewer,
      step.stepId,
      step,
      { fields: [], aiCallId: null, failure: null },
      { ...next, step: "derive" },
    );
    return { ok: true, next: "derive" };
  }

  if (
    deps.extractBatch &&
    deps.extractor.kind === "claude" &&
    (await countExtractingDocuments(step.viewer, step.buildingId)) >= BATCH_THRESHOLD
  ) {
    const queued = await queueBatchItem(step.viewer, step.stepId, step, {
      model: deps.models.extract,
      limits: deps.limits,
    });
    if (!queued.ok) return transient(queued.code);
    log.info("ingest.extract.batched");
    return { ok: true, next: null };
  }

  const result = await deps.extractor.pass1(
    { viewer: step.viewer, buildingId: step.buildingId, limits: deps.limits, log },
    {
      family,
      pages: input.pages,
      fileSha256: input.fileSha256,
      idempotencyKey: `extract:${step.documentId}:v${step.contentVersion}:a${step.attempt}`,
    },
  );
  if (!result.ok && result.reason === "transient") return transient("ai_unavailable");

  const fields = result.ok ? verifyFields(flattenFields(result.output), input.pages) : [];
  const failure = result.ok
    ? null
    : SOFT_FAILURES.has(result.reason)
      ? `extract_${result.reason}`
      : null;
  const unverified = fields.some((field) => field.verification === "unverified");
  const nextStep = unverified && deps.extractor.recheck ? "recheck" : "derive";
  await saveExtraction(
    step.viewer,
    step.stepId,
    step,
    { fields, aiCallId: result.ok ? result.aiCallId : null, failure },
    { ...next, step: nextStep },
  );
  log.info("ingest.extract", {
    fields: fields.length,
    unverified: fields.filter((f) => f.verification === "unverified").length,
    failure,
  });
  return { ok: true, next: nextStep };
};

// ─── recheck: pass 2 with citations ────────────────────────────────────────

/**
 * A citation confirms a field only if the code agrees too: the value is
 * checked against the cited passage like pass 1 checks it against the quote.
 */
export function confirmByCitation(
  field: { fieldKey: string; entityKey: string; value: unknown },
  evidence: { page: number; text: string },
  pages: PageIndex,
): boolean {
  if (!isFieldKey(field.fieldKey)) return false;
  const checked: VerifiedField = verifyField(
    {
      entityType: "document",
      entityKey: field.entityKey,
      fieldKey: field.fieldKey,
      value: field.value as VerifiedField["value"],
      quote: evidence.text,
      page: evidence.page,
    },
    pages,
  );
  return checked.detail !== "value_mismatch" && checked.location !== null;
}

export const recheckStep: StepBody = async (step, nextRunId, deps, log) => {
  const next = { ...step, runId: nextRunId, step: "derive" as const };
  const recheck = deps.extractor.recheck;
  const input = await loadExtractionInput(step.viewer, step.documentId);
  if (!input) return permanent("document_gone");
  const fields = recheck ? await loadUnverified(step.viewer, step.documentId, MAX_RECHECKS) : [];
  const blocks = sourceBlocks(input.pages);
  const index = new PageIndex(input.pages);
  const deadline = Date.now() + STEP_BUDGET_MS - 10_000;
  const updates: RecheckUpdate[] = [];

  for (const field of fields) {
    if (!recheck || Date.now() > deadline || !isFieldKey(field.fieldKey)) break;
    const result = await recheck(
      { viewer: step.viewer, buildingId: step.buildingId, limits: deps.limits, log },
      {
        idempotencyKey: `recheck:${field.id}:a${step.attempt}`,
        blocks,
        fieldKey: field.fieldKey,
        entityKey: field.entityKey,
        value: field.value,
      },
    );
    if (!result.ok) {
      // Nothing done yet and the API is down: retry the step; otherwise keep what we have.
      if (result.reason === "transient" && updates.length === 0) return transient("ai_unavailable");
      break;
    }
    if (
      result.verdict === "confirmed" &&
      result.evidence &&
      confirmByCitation(field, result.evidence, index)
    ) {
      updates.push({
        fieldId: field.id,
        verification: "verified_by_citation",
        detail: "cited",
        quote: result.evidence.text,
        page: result.evidence.page,
        charStart: result.evidence.start,
        charEnd: result.evidence.end,
        aiCallId: result.aiCallId,
      });
    }
  }
  await saveRecheck(step.viewer, step.stepId, updates, next);
  log.info("ingest.recheck", { checked: fields.length, confirmed: updates.length });
  return { ok: true, next: "derive" };
};

// ─── derive: registers and deadlines ───────────────────────────────────────

export const deriveStep: StepBody = async (step) => {
  await finishDerive(step.viewer, step.stepId, step);
  return { ok: true, next: null };
};
