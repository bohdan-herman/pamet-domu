"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/form-alert";
import type { Locale } from "@/i18n/routing";
import { formatWhen } from "@/lib/format";
import { loadMoreRequestsAction } from "../actions";
import { fill, plural, type InboxLabels } from "../labels";
import type { InboxSearch } from "../schemas";
import type { ClientRequestRow } from "../types";

const STATUS_BADGE = { open: "badge-info", answered: "badge-success", closed: "badge-neutral" };

/**
 * The request list (04-screens § 11, C§6, C§20): one link per row with the
 * unread dot (and "Nepřečteno" for screen readers), author and unit for
 * the board, the status for an owner, subject, a one-line snippet,
 * category, origin and message count. Keyset "Načíst dalších 20" moves
 * focus to the first new row. The open thread's row is marked current.
 */
export function RequestList({
  locale,
  buildingId,
  board,
  search,
  query,
  currentId,
  initialRows,
  initialCursor,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  board: boolean;
  search: InboxSearch;
  /** The filters as a query string ("?status=open"), kept on every row link. */
  query: string;
  currentId: string | null;
  initialRows: ClientRequestRow[];
  initialCursor: string | null;
  labels: InboxLabels;
}) {
  const [rows, setRows] = useState(initialRows);
  const [cursor, setCursor] = useState(initialCursor);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const firstNew = useRef<HTMLAnchorElement>(null);
  const [firstNewId, setFirstNewId] = useState<string | null>(null);
  // A new server render (filter change, a reply sent) starts the list over.
  const [source, setSource] = useState(initialRows);
  if (source !== initialRows) {
    setSource(initialRows);
    setRows(initialRows);
    setCursor(initialCursor);
  }
  const now = new Date();
  const base = `/${locale}/b/${buildingId}/inbox`;

  const loadMore = () => {
    if (!cursor) return;
    startTransition(async () => {
      const result = await loadMoreRequestsAction(locale, { buildingId, cursor, search });
      if (!result.ok) return setFailed(true);
      setFailed(false);
      setFirstNewId(result.items[0]?.id ?? null);
      setRows((current) => [...current, ...result.items]);
      setCursor(result.nextCursor);
      requestAnimationFrame(() => firstNew.current?.focus());
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={labels.list.label} className="flex flex-col divide-y divide-line">
        {rows.map((row) => {
          const when = new Date(row.lastActivityAt);
          const who = board
            ? [
                row.authorName,
                row.authorUnits ? fill(labels.row.unit, { units: row.authorUnits }) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : null;
          return (
            <li key={row.id}>
              <Link
                ref={row.id === firstNewId ? firstNew : undefined}
                href={`${base}/${row.id}${query}`}
                data-request-row={row.id}
                aria-current={row.id === currentId ? "page" : undefined}
                className="grid min-h-14 grid-cols-[0.75rem_minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 rounded-control px-2 py-3 hover:bg-hover aria-[current=page]:bg-accent-subtle"
              >
                <span className="row-span-3 pt-1.5" aria-hidden>
                  {row.unread ? <span className="block size-2 rounded-full bg-accent" /> : null}
                </span>
                <span className="truncate text-caption text-ink-muted">
                  {row.unread ? <span className="sr-only">{labels.row.unread}: </span> : null}
                  {who ?? (
                    <span className={`badge ${STATUS_BADGE[row.status]}`}>
                      {labels.status[row.status]}
                    </span>
                  )}
                </span>
                <time
                  dateTime={row.lastActivityAt}
                  className="text-caption text-ink-muted tabular-nums"
                >
                  {formatWhen(locale, when, now)}
                </time>
                <span
                  className={`col-span-2 line-clamp-2 text-sm text-ink ${row.unread ? "font-semibold" : "font-medium"}`}
                >
                  {row.subject}
                </span>
                <span className="col-span-2 truncate text-sm text-ink-muted">{row.snippet}</span>
                <span className="col-span-2 col-start-2 text-caption text-ink-muted">
                  {[
                    labels.category[row.category],
                    row.fromAsk ? labels.row.fromAsk : null,
                    plural(locale, row.messageCount, labels.row.messages),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {failed ? <Alert tone="danger">{labels.list.moreFailed}</Alert> : null}
      {cursor ? (
        <button
          type="button"
          className="btn btn-secondary self-start"
          aria-busy={pending || undefined}
          onClick={loadMore}
        >
          {pending ? labels.list.loading : labels.list.more}
        </button>
      ) : rows.length > 0 ? (
        <p className="px-2 text-caption text-ink-muted">
          {search.status === "open" || (board && !search.status)
            ? labels.list.endOpen
            : labels.list.end}
        </p>
      ) : null}
    </div>
  );
}
