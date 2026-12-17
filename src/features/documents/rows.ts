import "server-only";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { isProcessing, type DocStatus, type Visibility } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import type { DocumentSummary } from "@/server/dal/documents";

/** A drive row with its text already localised (initial render and "load more"). */
export interface DriveRow {
  id: string;
  href: string;
  title: string;
  /** "Stanovy · 3. 2. 2026 · 12 stran" */
  meta: string;
  visibility: Visibility;
  /** Null where the mark is omitted: "all owners" in owner views (02 § 8.1). */
  visibilityLabel: string | null;
  stamp: string | null;
  badges: { tone: "warning" | "neutral" | "info" | "danger"; text: string }[];
  status: DocStatus;
  /** The failure in words (C§6 failed row), or null. */
  failure: string | null;
}

const KNOWN_ERRORS = new Set([
  "encrypted",
  "unreadable",
  "too_many_pages",
  "no_text_layer",
  "checksum_mismatch",
  "file_missing",
  "size_mismatch",
  "not_pdf",
]);

/** A translator of the Documents namespace (next-intl, untyped messages). */
type DocumentsT = (key: string, values?: Record<string, string | number>) => string;

/** The localised reason of a failed document (unknown codes read as generic). */
export function failureText(t: DocumentsT, code: string | null): string {
  return code && KNOWN_ERRORS.has(code) ? t(`error_${code}`) : t("error_generic");
}

export function visibilityText(
  t: DocumentsT,
  visibility: Visibility,
  unitLabel: string | null,
): string {
  if (visibility === "board") return t("visBoard");
  if (visibility === "unit") return t("visUnit", { unit: unitLabel ?? "" });
  return t("visOwners");
}

export async function driveRows(
  locale: Locale,
  buildingId: string,
  board: boolean,
  documents: DocumentSummary[],
): Promise<DriveRow[]> {
  const t = await getTranslations({ locale, namespace: "Documents" });
  return documents.map((d) => {
    const meta = [
      t(`type_${d.docType}`),
      d.documentDate ? formatDate(locale, new Date(`${d.documentDate}T12:00:00Z`)) : null,
      d.pageCount ? t("pages", { count: d.pageCount }) : null,
    ].filter(Boolean);
    const badges: DriveRow["badges"] = [];
    if (board) {
      if (d.status === "review") badges.push({ tone: "warning", text: t("statusReview") });
      if (isProcessing(d.status)) badges.push({ tone: "info", text: t("statusProcessing") });
      if (d.status === "failed") badges.push({ tone: "danger", text: t("statusFailed") });
      if (!d.published && d.status !== "failed") {
        badges.push({ tone: "neutral", text: t("statusUnpublished") });
      }
    }
    return {
      id: d.id,
      href: `/${locale}/b/${buildingId}/documents/${d.id}`,
      title: d.title,
      meta: meta.join(" · "),
      visibility: d.visibility,
      visibilityLabel:
        !board && d.visibility === "owners" ? null : visibilityText(t, d.visibility, d.unitLabel),
      // Rows carry the official-text stamp only; the synthetic stamp lives on
      // the detail page and the viewer (design review M8, M-6: thirteen
      // identical stamps were the loudest thing in the list).
      stamp: d.sourceNote ? t("stampOfficial") : null,
      badges,
      status: d.status,
      failure: board && d.status === "failed" ? failureText(t, d.processingError) : null,
    };
  });
}
