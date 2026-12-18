"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { keepValues, type FormState } from "@/lib/form-state";
import { requireBoard } from "@/server/auth/guards";
import {
  assignObligation,
  createObligation,
  postponeObligation,
  setObligationStatus,
} from "@/server/dal/registers";
import { formatDay } from "@/lib/format";
import {
  asLocale,
  failure,
  fieldErrors,
  guarded,
  localeOf,
  typedFailure,
  typedGuarded,
  type ActionFailure,
} from "@/features/shared/action";
import {
  AssignObligationInput,
  CreateObligationInput,
  PostponeObligationInput,
  SetObligationStatusInput,
} from "./schemas";

/** [Hotovo], [Vrátit], [Skrýt] and the bulk "Označit hotové" (board only, US-09). */
export async function setObligationStatusAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = SetObligationStatusInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await setObligationStatus(board, {
      obligationIds: input.data.obligationIds,
      status: input.data.status,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    // The rows that changed, not the ids asked for (QA-06).
    const count = Math.max(1, result.changed);
    const message =
      input.data.status === "done"
        ? count === 1
          ? t("toastDone")
          : t("toastDoneMany", { count })
        : input.data.status === "dismissed"
          ? t("toastDismissed")
          : (await getTranslations({ locale, namespace: "Review" }))("toastUndone");
    return { ok: true as const, message };
  });
}

export async function createObligationAction(_: FormState, formData: FormData): Promise<FormState> {
  const locale = localeOf(formData);
  const input = CreateObligationInput.safeParse(Object.fromEntries(formData));
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    return failure(locale, "invalid", {
      fields: fieldErrors(input.error, { title: t("titleRequired"), dueOn: t("dateRequired") }),
      values: keepValues(formData, ["title", "dueOn", "visibility"]),
    });
  }
  return guarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    await createObligation(board, {
      title: input.data.title,
      dueOn: input.data.dueOn,
      visibility: input.data.visibility,
    });
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    return { status: "success" as const, message: t("added") };
  });
}

/** "Přiřadit" (C§25, board): an active board member, or nobody. */
export async function assignObligationAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = AssignObligationInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await assignObligation(board, {
      obligationId: input.data.obligationId,
      assigneeId: input.data.assigneeId,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    return {
      ok: true as const,
      message: input.data.assigneeId ? t("toastAssigned") : t("toastUnassigned"),
    };
  });
}

/** "Odložit…" (C§25, board): a new due date; the deadline stays open. */
export async function postponeObligationAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = PostponeObligationInput.safeParse(raw);
  if (!input.success) {
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    return typedFailure(locale, "invalid", t("dateRequired"));
  }
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await postponeObligation(board, {
      obligationId: input.data.obligationId,
      dueOn: input.data.dueOn,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    revalidatePath(`/${locale}/b/${board.buildingId}`, "layout");
    const t = await getTranslations({ locale, namespace: "Deadlines" });
    return {
      ok: true as const,
      message: t("toastPostponed", { date: formatDay(locale, input.data.dueOn) }),
    };
  });
}
