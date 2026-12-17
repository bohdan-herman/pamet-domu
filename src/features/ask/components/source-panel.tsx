"use client";

import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import Link from "next/link";
import { PdfViewer, type PdfViewerLabels } from "@/features/documents/components/pdf-viewer";
import { VisibilityMark } from "@/features/documents/components/visibility-mark";
import { fill, type AskLabels } from "../labels";
import type { AskerScope, ClientAnswer } from "../types";
import { Lens, visibilityLabel } from "./lens";

export type PanelTab = "document" | "lens";

/**
 * The source panel (C§22.6–22.7): tabs Document | What the answer is based
 * on. The document tab shows the cited quote at once (it never waits for
 * the PDF), then the page with the passage marked. A revoked source shows
 * only that it is gone.
 */
export function SourcePanel({
  locale,
  buildingId,
  answer,
  selected,
  tab,
  scope,
  labels,
  viewerLabels,
  zoom = 1,
  onTab,
  onSelect,
  onClose,
}: {
  locale: string;
  buildingId: string;
  answer: ClientAnswer;
  selected: number | null;
  tab: PanelTab;
  scope: AskerScope;
  labels: AskLabels;
  viewerLabels: PdfViewerLabels;
  /** The phone sheet renders the page at 1.5× fit width (C§22.6). */
  zoom?: number;
  onTab: (tab: PanelTab) => void;
  onSelect: (n: number) => void;
  onClose: () => void;
}) {
  const citation = answer.citations.find((c) => c.n === selected) ?? answer.citations[0] ?? null;
  const count = answer.citations.length;
  const tabClass = (active: boolean) =>
    `-mb-px h-full border-b-2 text-sm font-medium ${
      active ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink"
    }`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-end gap-5 border-b border-line px-5" role="tablist">
        {citation ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "document"}
            className={tabClass(tab === "document")}
            onClick={() => onTab("document")}
          >
            {labels.panel.document}
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          aria-selected={tab === "lens" || !citation}
          className={tabClass(tab === "lens" || !citation)}
          onClick={() => onTab("lens")}
        >
          {labels.panel.lens}
        </button>
        <span className="flex-1" />
        <button
          type="button"
          className="btn btn-quiet btn-icon btn-sm mb-1.5"
          aria-label={labels.panel.close}
          onClick={onClose}
        >
          <X aria-hidden strokeWidth={1.75} />
        </button>
      </div>

      {tab === "lens" || !citation ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4" role="tabpanel">
          <Lens
            locale={locale}
            scope={scope}
            searchedDocuments={answer.searchedDocuments}
            passages={answer.sources}
            labels={labels}
          />
        </div>
      ) : citation.revoked ? (
        <div className="px-5 py-4" role="tabpanel">
          <p className="text-sm text-ink-muted">{labels.panel.revoked}</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col" role="tabpanel">
          <div className="shrink-0 border-b border-line px-5 py-4">
            <p className="text-sm font-semibold">{citation.title}</p>
            {citation.heading ? (
              <p className="mt-0.5 text-caption text-ink-muted">{citation.heading}</p>
            ) : null}
            <div className="mt-3 flex items-center gap-2">
              <span className="cite ml-0!" aria-hidden>
                {citation.n}
              </span>
              <span className="text-caption text-ink-muted">
                {fill(labels.panel.cited, { page: citation.page })}
              </span>
              <span className="flex-1" />
              {scope.role === "board" || citation.visibility !== "owners" ? (
                <VisibilityMark
                  visibility={citation.visibility}
                  label={visibilityLabel(labels, citation)}
                />
              ) : null}
            </div>
            {citation.quote ? (
              <blockquote className="quote mt-2 line-clamp-6 border-l-2 max-md:line-clamp-3 border-highlight-edge pl-3 text-base">
                {citation.quote}
              </blockquote>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto bg-subtle px-5 py-5">
            <PdfViewer
              key={citation.chunkId}
              fileUrl={`/api/b/${buildingId}/documents/${citation.documentId}/file`}
              initialPage={citation.page}
              highlight={citation.quote}
              transcribedPages={[]}
              locale={locale}
              labels={viewerLabels}
              zoom={zoom}
            />
          </div>
          {/* Fixed columns, so the prev/next targets never shrink (M8 N-2). */}
          <div className="grid h-14 shrink-0 grid-cols-[auto_auto_auto_minmax(0,1fr)] items-center gap-1 border-t border-line px-3 md:px-5">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={labels.panel.prev}
              disabled={citation.n <= 1}
              onClick={() => onSelect(citation.n - 1)}
            >
              <ChevronLeft aria-hidden strokeWidth={1.75} />
            </button>
            <span className="px-1 text-sm whitespace-nowrap tabular-nums">
              {fill(labels.panel.counter, { n: citation.n, count })}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={labels.panel.next}
              disabled={citation.n >= count}
              onClick={() => onSelect(citation.n + 1)}
            >
              <ChevronRight aria-hidden strokeWidth={1.75} />
            </button>
            {/* One accessible name at every width; the phone label is its visible part (2.5.3). */}
            <Link
              className="btn btn-ghost btn-sm min-w-0 justify-self-end"
              aria-label={labels.panel.open}
              href={`/${locale}/b/${buildingId}/documents/${citation.documentId}?page=${citation.page}&hl=${citation.charStart}-${citation.charEnd}`}
            >
              <FileText aria-hidden strokeWidth={1.75} />
              <span className="truncate md:hidden">{labels.panel.openShort}</span>
              <span className="truncate max-md:hidden">{labels.panel.open}</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
