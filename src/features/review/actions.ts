"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isFieldKey } from "@/lib/extraction";
import { obligationSubject } from "@/features/deadlines/subject";
import { parseEditText } from "@/lib/field-value";
import { formatDay } from "@/lib/format";
import { requireBoard } from "@/server/auth/guards";
import {
  confirmVerified,
  decideSupersession,
  loadFieldKey,
  markReviewed,
  resetFields,
  retryExtraction,
  reviewField,
} from "@/server/dal/review";
import { getEnv } from "@/server/platform/env";
import { createLogger } from "@/server/platform/logger";
import { asLocale, typedFailure, typedGuarded, type ActionFailure } from "@/features/shared/action";
import { DocumentInput, ResetFieldsInput, ReviewFieldInput, SupersessionInput } from "./schemas";

/**
 * Review actions (M4.6, 04-screens § 8). Each one: zod → requireBoard →
 * the DAL (which writes under RLS and re-derives the registers) → a
 * localised message. Deadlines a confirmation created come back for the
 * "Přidán termín" toast.
 */

export interface ReviewSuccess {
  ok: true;
  message: string;
  /** "Přidán termín: … do …" for each deadline the change created. */
  deadlines: string[];
  /** Bulk confirm: the fields to put back on undo. */
  fieldIds?: string[];
}

const refresh = (locale: Locale, buildingId: string) =>
  revalidatePath(`/${locale}/b/${buildingId}`, "layout");

async function deadlineToasts(
  locale: Locale,
  created: { title: string; dueOn: string; source: string }[],
): Promise<string[]> {
  if (created.length === 0) return [];
  const t = await getTranslations({ locale, namespace: "Review" });
  const d = await getTranslations({ locale, namespace: "Deadlines" });
  const e = await getTranslations({ locale, namespace: "Extraction" });
  // One short line per action (design review M8, m-9): a single deadline
  // by its title, cut at 60 characters; several by their count.
  const [only] = created;
  if (created.length > 1 || !only) return [t("toastDeadlines", { count: created.length })];
  const title = d(`source_${only.source}`, {
    subject: obligationSubject(e, only.source, only.title),
  });
  return [
    t("toastDeadline", {
      title: title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title,
      date: formatDay(locale, only.dueOn),
    }),
  ];
}

export async function reviewFieldAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = ReviewFieldInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const t = await getTranslations({ locale, namespace: "Review" });
    let result;
    if (input.data.action === "edit") {
      const key = await loadFieldKey(board, input.data.fieldId);
      if (!key || !isFieldKey(key)) return typedFailure(locale, "not_found");
      const value = parseEditText(key, { text: input.data.text, unit: input.data.unit });
      if (value === null) return typedFailure(locale, "invalid", t("invalidValue"));
      result = await reviewField(board, { fieldId: input.data.fieldId, action: "edit", value });
    } else {
      result = await reviewField(board, {
        fieldId: input.data.fieldId,
        action: input.data.action,
      });
    }
    if (!result.ok) {
      return result.code === "invalid_value"
        ? typedFailure(locale, "invalid", t("invalidValue"))
        : typedFailure(locale, "not_found");
    }
    refresh(locale, board.buildingId);
    const message = {
      confirm: t("toastConfirmed"),
      reject: t("toastRejected"),
      edit: t("toastEdited"),
      reset: t("toastUndone"),
    }[input.data.action];
    return {
      ok: true as const,
      message,
      deadlines: await deadlineToasts(locale, result.newDeadlines),
    };
  });
}

/** "Potvrdit ověřené" (⇧C). */
export async function confirmVerifiedAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = DocumentInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await confirmVerified(board, input.data.documentId);
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, board.buildingId);
    const t = await getTranslations({ locale, namespace: "Review" });
    return {
      ok: true as const,
      message: t("toastBulk", { count: result.fieldIds.length }),
      deadlines: await deadlineToasts(locale, result.newDeadlines),
      fieldIds: result.fieldIds,
    };
  });
}

/** "Zpět" after a bulk confirm. */
export async function resetFieldsAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = ResetFieldsInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await resetFields(board, input.data.documentId, input.data.fieldIds);
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, board.buildingId);
    const t = await getTranslations({ locale, namespace: "Review" });
    return { ok: true as const, message: t("toastUndone"), deadlines: [] };
  });
}

export async function markReviewedAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = DocumentInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await markReviewed(board, input.data.documentId);
    if (!result.ok) return typedFailure(locale, "conflict");
    refresh(locale, board.buildingId);
    const t = await getTranslations({ locale, namespace: "Review" });
    return { ok: true as const, message: t("reviewed"), deadlines: [] };
  });
}

/** "Zkusit znovu" of the partial state: extraction runs again as the uploader. */
export async function retryExtractionAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = DocumentInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const runId = crypto.randomUUID();
    const result = await retryExtraction(board, input.data.documentId, runId);
    const t = await getTranslations({ locale, namespace: "Review" });
    if (!result.ok) {
      return result.code === "not_retryable"
        ? typedFailure(locale, "conflict", t("notRetryable"))
        : typedFailure(locale, "not_found");
    }
    try {
      await getEnv().INGEST_QUEUE.send({
        v: 1,
        kind: "ingest",
        requestId: crypto.randomUUID(),
        documentId: input.data.documentId,
        buildingId: board.buildingId,
        actorUserId: result.uploaderId,
        contentVersion: result.contentVersion,
        step: "extract",
        runId,
      });
    } catch (error) {
      // The step is pending; the reclaim job re-sends it (ADR 0011).
      createLogger().error("ingest.enqueue.failed", { error, documentId: input.data.documentId });
    }
    refresh(locale, board.buildingId);
    return { ok: true as const, message: t("retrying"), deadlines: [] };
  });
}

/** "Ano, nahrazuje" / "Ne" on a supersession proposal. */
export async function decideSupersessionAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<ReviewSuccess | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = SupersessionInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await decideSupersession(board, {
      resolutionId: input.data.resolutionId,
      supersedesId: input.data.supersedesId,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, board.buildingId);
    const t = await getTranslations({ locale, namespace: "Review" });
    return {
      ok: true as const,
      message: input.data.supersedesId ? t("superseded") : t("kept"),
      deadlines: [],
    };
  });
}
