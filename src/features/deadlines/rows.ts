import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { daysUntil, formatDay } from "@/lib/format";
import { typesetText } from "@/lib/typeset";
import type { ObligationDto } from "@/server/dal/registers";
import type { DeadlineRow, DeadlineTone } from "./components/deadline-list";
import { obligationSubject } from "./subject";

/** C§25 dots: overdue danger, ≤ 7 days warning, ≤ 30 days outline, later none. */
export function toneOf(days: number, status: ObligationDto["status"]): DeadlineTone {
  if (status === "done") return "done";
  if (days < 0) return "overdue";
  if (days <= 7) return "week";
  if (days <= 30) return "month";
  return "later";
}

/**
 * "za 7 dní", "po termínu 12 dní"; beyond 90 days in months and beyond two
 * years in years (design review M8, m-16: "za 1 061 dní" reads as noise).
 */
function distance(
  t: Awaited<ReturnType<typeof getTranslations<"Deadlines">>>,
  days: number,
): string {
  const far = Math.abs(days);
  const late = days < 0;
  if (far > 730) {
    const years = Math.floor(far / 365);
    return late ? t("overdueYears", { years }) : t("inYears", { years });
  }
  if (far > 90) {
    const months = Math.round(far / 30.44);
    return late ? t("overdueMonths", { months }) : t("inMonths", { months });
  }
  return late ? t("overdueDays", { days: far }) : t("inDays", { days });
}

export async function deadlineRows(
  locale: Locale,
  buildingId: string,
  today: string,
  items: ObligationDto[],
): Promise<DeadlineRow[]> {
  const t = await getTranslations({ locale, namespace: "Deadlines" });
  const x = await getTranslations({ locale, namespace: "Extraction" });
  const r = await getTranslations({ locale, namespace: "Registers" });
  return items.map((o) => {
    const days = daysUntil(today, o.dueOn);
    const subject = obligationSubject(x, o.source, o.title);
    return {
      id: o.id,
      title: typesetText(locale, t(`source_${o.source}`, { subject })),
      source: o.document
        ? typesetText(
            locale,
            [o.document.title, o.document.page ? r("page", { page: o.document.page }) : null]
              .filter(Boolean)
              // "s. 1" stays with the title's last word (design re-check N-6).
              .join("\u00a0·\u00a0"),
          )
        : null,
      sourceHref: o.document
        ? `/${locale}/b/${buildingId}/documents/${o.document.id}${o.document.page ? `?page=${o.document.page}` : ""}`
        : null,
      relative:
        o.status === "done" && o.completedAt
          ? t("doneOn", { date: formatDay(locale, o.completedAt.slice(0, 10)) })
          : distance(t, days),
      absolute: formatDay(locale, o.dueOn),
      tone: toneOf(days, o.status),
      status: o.status,
      pendingReview: o.reviewStatus === "pending",
      forOwners: o.visibility === "owners",
      dueOn: o.dueOn,
      assignee: o.assignee,
    };
  });
}
