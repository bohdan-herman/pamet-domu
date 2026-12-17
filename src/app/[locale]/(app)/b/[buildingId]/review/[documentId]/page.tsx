import { ArrowLeft, FileText } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/form-alert";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { VisibilityMark } from "@/features/documents/components/visibility-mark";
import { obligationSubject } from "@/features/deadlines/subject";
import { markReviewedAction, retryExtractionAction } from "@/features/review/actions";
import { ReviewActionButton } from "@/features/review/components/review-action-button";
import { ReviewFields } from "@/features/review/components/review-fields";
import { SupersessionPrompt } from "@/features/review/components/supersession-prompt";
import { reviewFieldsLabels, reviewRows } from "@/features/review/rows";
import { pageLocale } from "@/i18n/locale";
import { formatDay } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { loadDocumentReview } from "@/server/dal/review";
import { claudeConfig, getEnv } from "@/server/platform/env";

type Props = PageProps<"/[locale]/b/[buildingId]/review/[documentId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Review" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * Review of one document (04-screens § 8, C§23): identity, the suspicious
 * banner, the fields by verification, what confirming creates and the
 * supersession proposals. Board only; anything else is not-found.
 */
export default async function ReviewDocumentPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId, documentId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const board = await boardOnPage(locale, buildingId, `${base}/review/${documentId}`);
  const review = await loadDocumentReview(board, documentId);
  if (!review) notFound();
  const [t, d, dl, x] = await Promise.all([
    getTranslations({ locale, namespace: "Review" }),
    getTranslations({ locale, namespace: "Documents" }),
    getTranslations({ locale, namespace: "Deadlines" }),
    getTranslations({ locale, namespace: "Extraction" }),
  ]);
  const { rows, bulkCount } = await reviewRows(locale, buildingId, review);
  const labels = await reviewFieldsLabels(locale, bulkCount);
  const { document } = review;
  const processing = document.status !== "review" && document.status !== "ready";
  const partial = review.extractionNote?.startsWith("extract_") ?? false;
  const stub = claudeConfig(getEnv()) === null && rows.length > 0;
  const ref = { buildingId, documentId };

  return (
    <div className="flex max-w-wide flex-col gap-6">
      <Toaster />
      <div className="flex flex-col gap-3">
        <Link href={`${base}/review`} className="btn btn-quiet btn-sm -ml-2.5 self-start">
          <ArrowLeft aria-hidden strokeWidth={1.75} />
          {t("backToQueue")}
        </Link>
        <h1 className="text-heading font-semibold text-balance md:text-page">
          {typeset(locale, document.title)}
        </h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          {d(`type_${document.docType}`)}
          <Link href={`${base}/documents/${document.id}`} className="btn btn-quiet btn-sm">
            <FileText aria-hidden strokeWidth={1.75} />
            {t("openDocument")}
          </Link>
        </p>
        {document.suspicious ? (
          <Alert tone="danger">{typeset(locale, d("suspicious"))}</Alert>
        ) : null}
        {stub ? <Alert tone="info">{typeset(locale, t("stub"))}</Alert> : null}
      </div>

      {processing ? (
        <p className="text-ink-muted">{t("processing")}</p>
      ) : partial ? (
        <div className="flex flex-col items-start gap-2">
          <Alert tone="danger">{typeset(locale, t("partial"))}</Alert>
          <div className="flex flex-wrap items-center gap-2">
            <ReviewActionButton
              className="btn btn-secondary btn-sm"
              action={retryExtractionAction.bind(null, ref, locale)}
            >
              {t("partialRetry")}
            </ReviewActionButton>
            <Link href={`${base}/deadlines`} className="btn btn-quiet btn-sm">
              {t("partialManual")}
            </Link>
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-ink-muted">{typeset(locale, t("noFields"))}</p>
          {document.status === "review" ? (
            <ReviewActionButton
              className="btn btn-secondary"
              action={markReviewedAction.bind(null, ref, locale)}
            >
              {t("markReviewed")}
            </ReviewActionButton>
          ) : null}
        </div>
      ) : (
        <ReviewFields
          locale={locale}
          buildingId={buildingId}
          documentId={documentId}
          rows={rows}
          bulkCount={bulkCount}
          deadlinesHref={`${base}/deadlines`}
          labels={labels}
        />
      )}

      {review.obligations.length > 0 ? (
        <section aria-labelledby="creates" className="flex flex-col gap-2">
          <h2 id="creates" className="text-title font-semibold">
            {review.obligations.every((o) => o.reviewStatus !== "pending")
              ? t("created")
              : t("creates")}
          </h2>
          {/* Visibility as marks, created deadlines as links (design review M8 M-9, m-9). */}
          <ul className="flex flex-col gap-1 text-sm">
            {review.obligations.map((o) => {
              const subject = typeset(
                locale,
                dl(`source_${o.source}`, { subject: obligationSubject(x, o.source, o.title) }),
              );
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-x-2">
                  {o.reviewStatus === "pending" ? (
                    <span>{subject}</span>
                  ) : (
                    <Link
                      href={`${base}/deadlines#deadline-${o.id}`}
                      className="text-accent-ink underline decoration-1 underline-offset-2"
                    >
                      {subject}
                    </Link>
                  )}
                  <span className="text-ink-muted tabular-nums">{formatDay(locale, o.dueOn)}</span>
                  <VisibilityMark
                    visibility={o.visibility}
                    label={o.visibility === "owners" ? dl("visOwners") : dl("visBoard")}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {review.supersession.map((p) => (
        <section key={p.resolutionId} aria-label={t("supersedes")} className="flex flex-col gap-2">
          <SupersessionPrompt
            locale={locale}
            buildingId={buildingId}
            resolutionId={p.resolutionId}
            current={p.text}
            candidates={p.candidates.map((c) => ({
              id: c.id,
              label: c.number,
              text: c.text,
              question: t("supersession", {
                number: p.number,
                date: p.meetingDate ? formatDay(locale, p.meetingDate) : "–",
                old: c.number,
                oldDate: c.meetingDate ? formatDay(locale, c.meetingDate) : "–",
              }),
            }))}
            labels={{ supersedes: t("supersedes"), keeps: t("keeps") }}
          />
        </section>
      ))}
    </div>
  );
}
