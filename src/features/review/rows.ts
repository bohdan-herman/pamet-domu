import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { badgeOf, isDeterministicallyVerified, isFieldKey, specOf } from "@/lib/extraction";
import { editInputOf, toEditText } from "@/lib/field-value";
import type { DocumentReview } from "@/server/dal/review";
import type { ReviewFieldsLabels, ReviewRow } from "./components/review-fields";
import { extractionText } from "./format";

/** The review rows of a document, formatted on the server (labels, values, notes). */
export async function reviewRows(
  locale: Locale,
  buildingId: string,
  review: DocumentReview,
): Promise<{ rows: ReviewRow[]; bulkCount: number }> {
  const x = await extractionText(locale);
  const viewer = `/${locale}/b/${buildingId}/documents/${review.document.id}`;
  const rows: ReviewRow[] = [];
  for (const f of review.fields) {
    if (!isFieldKey(f.fieldKey)) continue;
    const key = f.fieldKey;
    const spec = specOf(key);
    const edit = toEditText(key, f.value);
    const options =
      spec.kind === "boolean"
        ? [
            { value: "true", label: x.t("yes") },
            { value: "false", label: x.t("no") },
          ]
        : spec.kind === "period"
          ? (["days", "months", "years"] as const).map((u) => ({
              value: u,
              label: x.t(`period.${u}`, { n: 2 }).replace(/^\d+\s*/, ""),
            }))
          : (spec.values ?? []).map((v) => ({ value: v, label: x.enumLabel(key, v) }));
    const hl = f.charStart !== null && f.charEnd !== null ? `&hl=${f.charStart}-${f.charEnd}` : "";
    rows.push({
      id: f.id,
      entity: x.entity(f.entityKey),
      label: x.label(key),
      display: x.value(key, f.value),
      original: f.originalValue !== null ? x.value(key, f.originalValue) : null,
      input: editInputOf(key),
      editText: edit.text,
      ...(edit.unit ? { editUnit: edit.unit } : {}),
      options,
      quote: f.quote,
      page: f.pageNo,
      href: f.pageNo ? `${viewer}?page=${f.pageNo}${hl}` : null,
      badge: badgeOf(f.verification),
      detail: x.t(`detail.${f.detail}`),
      status: f.reviewStatus,
      reviewedBy: f.reviewedBy,
    });
  }
  const bulkCount = review.fields.filter(
    (f) => f.reviewStatus === "pending" && isDeterministicallyVerified(f.verification),
  ).length;
  return { rows, bulkCount };
}

export async function reviewFieldsLabels(
  locale: Locale,
  bulkCount: number,
): Promise<ReviewFieldsLabels> {
  const t = await getTranslations({ locale, namespace: "Review" });
  const x = await getTranslations({ locale, namespace: "Extraction" });
  const raw = (key: string) => t.raw(key) as string;
  return {
    fields: t("fields"),
    groups: {
      verified: t("groupVerified"),
      citation: t("groupCitation"),
      unverified: t("groupUnverified"),
      edited: x("badge.edited"),
      done: t("groupDone"),
    },
    badges: {
      verified: x("badge.verified"),
      citation: x("badge.citation"),
      unverified: x("badge.unverified"),
      edited: x("badge.edited"),
    },
    confirm: t("confirm"),
    edit: t("edit"),
    reject: t("reject"),
    save: t("save"),
    cancel: t("cancel"),
    undo: t("undo"),
    restore: t("restore"),
    original: raw("restoreOriginal"),
    confirmedBy: raw("confirmedBy"),
    confirmed: t("confirmed"),
    rejected: t("rejected"),
    page: raw("page"),
    openPage: raw("openPage"),
    fullQuote: t("fullQuote"),
    confirmAll: t("confirmAll", { count: bulkCount }),
    keyboard: t("keyboard"),
    saveFailed: t("saveFailed"),
    show: t("show"),
    valueLabel: raw("valueLabel"),
  };
}
