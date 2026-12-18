import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/routing";
import { REQUEST_CATEGORIES, REQUEST_STATUSES, type RequestCategory } from "@/lib/inbox";
import type { InboxCounts, RequestRow } from "@/server/dal/requests";
import { filtersOf, inboxQuery } from "../filters";
import { fill, type InboxLabels } from "../labels";
import { toClientRow } from "../rows";
import type { InboxSearch } from "../schemas";
import { CategoryFilter } from "./category-filter";
import { NewRequestDialog } from "./new-request-dialog";
import { RequestList } from "./request-list";

/**
 * The list column (04-screens § 11): status chips with counts and the
 * category chip, then the list or the state that fits — first run, inbox
 * zero with a link to the answered ones, the owner's empty inbox, or no
 * results for a filter with "Zrušit filtr".
 */
export function RequestsPane({
  locale,
  buildingId,
  board,
  search,
  counts,
  page,
  currentId,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  board: boolean;
  search: InboxSearch;
  counts: InboxCounts;
  page: { items: RequestRow[]; nextCursor: string | null };
  currentId: string | null;
  labels: InboxLabels;
}) {
  const base = `/${locale}/b/${buildingId}/inbox`;
  const filters = filtersOf(board ? "board" : "owner", search);
  const total = counts.open + counts.answered + counts.closed;
  const link = (next: InboxSearch) => `${base}${inboxQuery(next)}`;
  const statusHref = (status: (typeof REQUEST_STATUSES)[number]) =>
    link({ ...search, status: filters.status === status ? "all" : status });
  const categoryHrefs = Object.fromEntries([
    ...REQUEST_CATEGORIES.map((c) => [c, link({ ...search, category: c })]),
    ["none", link({ ...search, category: undefined })],
  ]) as Record<RequestCategory | "none", string>;

  const empty = () => {
    if (total === 0) {
      return board ? (
        <EmptyState title={labels.empty.boardTitle} body={labels.empty.boardBody} />
      ) : (
        <EmptyState title={labels.empty.ownerTitle} body={labels.empty.ownerBody}>
          <NewRequestDialog locale={locale} buildingId={buildingId} labels={labels} />
        </EmptyState>
      );
    }
    if (filters.category) {
      return (
        <EmptyState
          title={fill(labels.empty.noResults, { category: labels.category[filters.category] })}
        >
          <Link href={categoryHrefs.none} className="btn btn-secondary self-start">
            {labels.filters.clear}
          </Link>
        </EmptyState>
      );
    }
    if (filters.status === "open") {
      return (
        <EmptyState title={labels.empty.zeroTitle}>
          {counts.answered > 0 ? (
            <Link
              href={link({ status: "answered" })}
              className="self-start text-sm text-accent-ink underline-offset-2 hover:underline"
            >
              {fill(labels.empty.zeroAnswered, { count: counts.answered })}
            </Link>
          ) : null}
        </EmptyState>
      );
    }
    return (
      <EmptyState title={labels.empty.noResultsStatus}>
        <Link href={link({ status: "all" })} className="btn btn-secondary self-start">
          {labels.filters.clearAll}
        </Link>
      </EmptyState>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {total > 0 ? (
        <div
          role="group"
          aria-label={labels.filters.label}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
        >
          {REQUEST_STATUSES.map((status) => {
            const active = filters.status === status;
            return (
              <Link
                key={status}
                href={statusHref(status)}
                className="chip"
                aria-current={active ? "true" : undefined}
              >
                {labels.filters[status]}
                <span className="tabular-nums text-ink-muted">· {counts[status]}</span>
                {active ? <X aria-hidden strokeWidth={1.75} /> : null}
              </Link>
            );
          })}
          <CategoryFilter current={filters.category} hrefFor={categoryHrefs} labels={labels} />
        </div>
      ) : null}
      {page.items.length === 0 ? (
        empty()
      ) : (
        <RequestList
          locale={locale}
          buildingId={buildingId}
          board={board}
          search={search}
          query={inboxQuery(search)}
          currentId={currentId}
          initialRows={page.items.map(toClientRow)}
          initialCursor={page.nextCursor}
          labels={labels}
        />
      )}
    </div>
  );
}

function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex max-w-md flex-col gap-2 py-6">
      <p className="text-title font-semibold">{title}</p>
      {body ? <p className="text-sm text-ink-muted">{body}</p> : null}
      {children ? <div className="mt-2 flex flex-col">{children}</div> : null}
    </div>
  );
}
