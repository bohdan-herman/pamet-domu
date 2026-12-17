import "server-only";
import { getTranslations } from "next-intl/server";
import { createElement } from "react";
import { VisibilityMark } from "@/features/documents/components/visibility-mark";
import type { Locale } from "@/i18n/routing";
import type { DeadlineListLabels } from "./components/deadline-list";

/** Labels of the deadline rows (Deadlines page and the building home). */
export async function deadlineListLabels(locale: Locale): Promise<DeadlineListLabels> {
  const t = await getTranslations({ locale, namespace: "Deadlines" });
  const r = await getTranslations({ locale, namespace: "Review" });
  return {
    markDone: t("markDone"),
    markDoneSelected: t("markDoneSelected"),
    selected: t.raw("selected") as string,
    clearSelection: t("clearSelection"),
    select: t.raw("select") as string,
    reopen: t("reopen"),
    undo: r("undo"),
    pendingReview: t("pendingReview"),
    markDoneFor: t.raw("markDoneFor") as string,
    marks: {
      owners: createElement(VisibilityMark, { visibility: "owners", label: t("visOwners") }),
      board: createElement(VisibilityMark, { visibility: "board", label: t("visBoard") }),
    },
    menu: t.raw("menu") as string,
    postpone: t("postpone"),
    postponeTitle: t("postponeTitle"),
    postponeDate: t("postponeDate"),
    postponeSubmit: t("postponeSubmit"),
    cancel: t("cancel"),
    reject: t("reject"),
    assign: t("assign"),
    assignNobody: t("assignNobody"),
    assignedTo: t.raw("assignedTo") as string,
  };
}
