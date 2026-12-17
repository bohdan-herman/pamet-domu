"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/form-alert";
import type { Locale } from "@/i18n/routing";
import { isProcessing } from "@/lib/documents";
import { loadMoreDocumentsAction } from "../actions";
import type { DriveRow } from "../rows";
import type { DriveSearch } from "../schemas";
import { StageTracker, type StageTrackerLabels } from "./stage-tracker";
import { rowEdgeClass, VisibilityMark } from "./visibility-mark";
import { typeset } from "@/lib/typeset";

export interface DocumentListLabels {
  loadMore: string;
  loadMoreFailed: string;
  endOfList: string;
  tracker: StageTrackerLabels;
}

/**
 * The drive list (04-screens § 6, C§6, C§20): one link per row, the
 * visibility edge in the gutter, a compact stage tracker on rows being
 * processed (board), keyset "Načíst dalších 20" with focus on the first
 * new row.
 */
export function DocumentList({
  locale,
  buildingId,
  board,
  search,
  initialRows,
  initialCursor,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  board: boolean;
  search: DriveSearch;
  initialRows: DriveRow[];
  initialCursor: string | null;
  labels: DocumentListLabels;
}) {
  // The server's first page plus the pages loaded here. A refresh (after an
  // upload, or when a tracked document is processed) brings a new first
  // page, which replaces the list: state seeded once would keep showing
  // the drive as it was before the upload.
  const [list, setList] = useState({ base: initialRows, rows: initialRows, cursor: initialCursor });
  if (list.base !== initialRows) {
    setList({ base: initialRows, rows: initialRows, cursor: initialCursor });
  }
  const { rows, cursor } = list;
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const firstNew = useRef<HTMLAnchorElement>(null);
  const [firstNewId, setFirstNewId] = useState<string | null>(null);

  const loadMore = () => {
    if (!cursor) return;
    startTransition(async () => {
      const result = await loadMoreDocumentsAction({ buildingId, cursor, search }, locale);
      if (!result.ok) return setFailed(true);
      setFailed(false);
      setFirstNewId(result.rows[0]?.id ?? null);
      setList((current) => ({
        ...current,
        rows: [...current.rows, ...result.rows],
        cursor: result.nextCursor,
      }));
      requestAnimationFrame(() => firstNew.current?.focus());
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-line">
        {rows.map((row) => (
          <li key={row.id} className={`-ml-3 pl-3 ${rowEdgeClass(row.visibility)}`}>
            <Link
              ref={row.id === firstNewId ? firstNew : undefined}
              href={row.href}
              className="flex min-h-14 flex-col gap-1 rounded-control px-2 py-3 hover:bg-hover"
            >
              <span className="line-clamp-2 text-sm font-medium text-ink">
                {typeset(locale, row.title)}
              </span>
              <span className="text-caption text-ink-muted">{row.meta}</span>
              <span className="flex flex-wrap items-center gap-2">
                {row.badges.map((badge) => (
                  <span key={badge.text} className={`badge badge-${badge.tone}`}>
                    {badge.text}
                  </span>
                ))}
                {row.visibilityLabel ? (
                  <VisibilityMark visibility={row.visibility} label={row.visibilityLabel} />
                ) : null}
                {row.stamp ? <span className="stamp">{row.stamp}</span> : null}
              </span>
              {row.failure ? (
                <span className="flex items-start gap-1 text-caption text-danger-ink">
                  <CircleAlert
                    aria-hidden
                    className="mt-0.5 size-3.5 shrink-0"
                    strokeWidth={1.75}
                  />
                  {row.failure}
                </span>
              ) : null}
            </Link>
            {board && isProcessing(row.status) ? (
              <div className="px-2 pb-3">
                <StageTracker
                  compact
                  statusUrl={`/api/b/${buildingId}/documents/${row.id}/status`}
                  initial={{ status: row.status, steps: [] }}
                  labels={labels.tracker}
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {failed ? <Alert tone="danger">{labels.loadMoreFailed}</Alert> : null}
      {cursor ? (
        <button
          type="button"
          className="btn btn-secondary self-start"
          aria-busy={pending || undefined}
          onClick={loadMore}
        >
          {labels.loadMore}
        </button>
      ) : rows.length > 0 ? (
        <p className="text-caption text-ink-muted">{labels.endOfList}</p>
      ) : null}
    </div>
  );
}
