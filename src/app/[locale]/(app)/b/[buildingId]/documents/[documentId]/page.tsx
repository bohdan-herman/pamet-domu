import { ArrowLeft, ClipboardCheck, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/form-alert";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { DocumentControls } from "@/features/documents/components/document-controls";
import { PdfViewer } from "@/features/documents/components/pdf-viewer";
import { StageTracker } from "@/features/documents/components/stage-tracker";
import { VisibilityMark } from "@/features/documents/components/visibility-mark";
import { documentLabels } from "@/features/documents/labels";
import { failureText, visibilityText } from "@/features/documents/rows";
import { pageLocale } from "@/i18n/locale";
import { formatDate, formatDuration } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { getDocumentDetail } from "@/server/dal/documents";
import { getPageExcerpt } from "@/server/dal/retrieval";

type Props = PageProps<"/[locale]/b/[buildingId]/documents/[documentId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { t } = await documentLabels(locale);
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * A document (04-screens § 5–6): header with type, date, pages, stamp and
 * audience; for the board the stage tracker, audience, publication and
 * retry; the PDF for everyone who may see it. Missing and forbidden look
 * the same (not-found page).
 */
export default async function DocumentPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId, documentId } = await params;
  const drive = `/${locale}/b/${buildingId}/documents`;
  const viewer = await memberOnPage(locale, buildingId, `${drive}/${documentId}`);
  const document = await getDocumentDetail(viewer, documentId);
  if (!document) notFound();
  const board = viewer.role === "board";
  const labels = await documentLabels(locale);
  const { t } = labels;
  const query = await searchParams;
  const page = Number(query.page);
  const initialPage = Number.isInteger(page) && page > 0 ? page : 1;
  // A citation opens the page with its passage marked (`hl=start-end`).
  const range = typeof query.hl === "string" ? /^(\d{1,6})-(\d{1,6})$/.exec(query.hl) : null;
  const highlight = range
    ? await getPageExcerpt(viewer, documentId, initialPage, {
        start: Number(range[1]),
        end: Number(range[2]),
      })
    : null;
  const fileUrl = `/api/b/${buildingId}/documents/${documentId}/file`;
  const readable = document.status !== "uploading" && document.status !== "failed";

  const meta = [
    t(`type_${document.docType}`),
    document.documentDate
      ? formatDate(locale, new Date(`${document.documentDate}T12:00:00Z`))
      : null,
    document.pageCount ? t("pages", { count: document.pageCount }) : null,
    board ? t("uploadedOn", { date: formatDate(locale, new Date(document.createdAt)) }) : null,
  ].filter(Boolean);
  const showMark = board || document.visibility !== "owners";

  return (
    <div className="flex max-w-wide flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link href={drive} className="btn btn-quiet btn-sm -ml-2.5 self-start">
          <ArrowLeft aria-hidden strokeWidth={1.75} />
          {t("backToDrive")}
        </Link>
        <h1 className="text-heading font-semibold text-balance md:text-page">
          {typeset(locale, document.title)}
        </h1>
        <p className="text-sm text-ink-muted">{meta.join(" · ")}</p>
        {board && (document.status === "review" || document.status === "ready") ? (
          <Link
            href={`/${locale}/b/${buildingId}/review/${documentId}`}
            className={`btn btn-sm self-start ${document.status === "review" ? "btn-primary" : "btn-quiet -ml-2.5"}`}
          >
            <ClipboardCheck aria-hidden strokeWidth={1.75} />
            {t("reviewFields")}
          </Link>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {showMark ? (
            <VisibilityMark
              visibility={document.visibility}
              label={visibilityText(t, document.visibility, document.unitLabel)}
            />
          ) : null}
          {document.isSynthetic ? <span className="stamp">{t("stampSynthetic")}</span> : null}
          {document.sourceNote ? <span className="stamp">{t("stampOfficial")}</span> : null}
          {document.textSource === "ai_transcription" || document.textSource === "mixed" ? (
            <span className="text-caption text-ink-muted">{t("transcribed")}</span>
          ) : null}
          {readable ? (
            <a href={`${fileUrl}?download=1`} className="btn btn-ghost btn-sm">
              <Download aria-hidden strokeWidth={1.75} />
              {t("download")}
            </a>
          ) : null}
        </div>
        {board && document.suspicious ? <Alert tone="info">{t("suspicious")}</Alert> : null}
      </div>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {readable ? (
            <PdfViewer
              fileUrl={fileUrl}
              initialPage={initialPage}
              highlight={highlight}
              transcribedPages={document.transcribedPages}
              locale={locale}
              labels={labels.viewer(document.title)}
            />
          ) : null}
        </div>
        {board ? (
          <aside className="flex flex-col gap-6 xl:order-last">
            <section className="flex flex-col gap-2">
              <h2 className="field-label">{t("processing")}</h2>
              <StageTracker
                key={document.status}
                statusUrl={`/api/b/${buildingId}/documents/${documentId}/status`}
                initial={{ status: document.status, steps: document.steps }}
                labels={labels.tracker}
                processed={
                  document.processing
                    ? {
                        duration: formatDuration(
                          locale,
                          document.processing.finishedAt.getTime() -
                            document.processing.startedAt.getTime(),
                        ),
                        date: formatDate(locale, document.processing.finishedAt),
                      }
                    : null
                }
              />
              {document.status === "failed" ? (
                <Alert tone="danger">{failureText(t, document.processingError)}</Alert>
              ) : null}
            </section>
            <DocumentControls
              locale={locale}
              buildingId={buildingId}
              documentId={documentId}
              visibility={document.visibility}
              unitId={document.unitId}
              published={document.published}
              publishable={document.status === "review" || document.status === "ready"}
              reviewPending={document.status === "review"}
              failed={document.status === "failed"}
              units={document.units}
              labels={labels.controls}
            />
          </aside>
        ) : null}
      </div>
      <Toaster />
    </div>
  );
}
