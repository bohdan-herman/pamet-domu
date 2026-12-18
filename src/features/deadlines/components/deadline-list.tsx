"use client";

import { Check } from "lucide-react";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { toast } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { setObligationStatusAction } from "../actions";
import { initials } from "@/lib/initials";
import { DeadlineMenu, type BoardPerson } from "./deadline-menu";

export type DeadlineTone = "overdue" | "week" | "month" | "later" | "done";

export interface DeadlineRow {
  id: string;
  title: string;
  /** "Zpráva o kontrole spalinové cesty 2025 · s. 2" */
  source: string | null;
  sourceHref: string | null;
  /** "za 7 dní", "po termínu 12 dní", "Hotovo 8. 12. 2026" */
  relative: string;
  /** "15. 12. 2026" */
  absolute: string;
  tone: DeadlineTone;
  status: "open" | "done" | "dismissed";
  pendingReview: boolean;
  forOwners: boolean;
  /** ISO day: the default of "Odložit…". */
  dueOn: string;
  /** The board member taking care of it (board only). */
  assignee: { id: string; name: string } | null;
}

export interface DeadlineListLabels {
  markDone: string;
  markDoneSelected: string;
  /** "Vybráno: {count}" (a plain template: the count changes on the client) */
  selected: string;
  clearSelection: string;
  /** "Vybrat {title}" */
  select: string;
  reopen: string;
  undo: string;
  pendingReview: string;
  /** "Hotovo: {title}" (the button's accessible name, m-18) */
  markDoneFor: string;
  /**
   * The rows' visibility marks, rendered on the server (`deadlineListLabels`)
   * so their icons never ship in this component's JS (home budget, M8).
   */
  marks: { owners: ReactNode; board: ReactNode };
  /** "Další akce: {title}" */
  menu: string;
  postpone: string;
  postponeTitle: string;
  postponeDate: string;
  postponeSubmit: string;
  cancel: string;
  reject: string;
  assign: string;
  assignNobody: string;
  /** "Přiřazeno: {name}" */
  assignedTo: string;
}

const DOT: Record<DeadlineTone, string> = {
  overdue: "bg-danger",
  week: "bg-warning",
  month: "border-2 border-ink-muted",
  later: "",
  done: "bg-success",
};

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/**
 * Deadline rows (C§25) in sections. The board marks them done one by one
 * ([Hotovo], optimistic, with undo) or selects several; with `people`
 * (the Deadlines page) each row also has the menu Odložit…, Zamítnout
 * (hidden, with undo) and Přiřadit, and shows its assignee's initials.
 * Owners only read.
 */
export function DeadlineList({
  locale,
  buildingId,
  sections,
  canEdit,
  people,
  bulk = false,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  sections: { id: string; title: string | null; rows: DeadlineRow[]; collapsed?: boolean }[];
  canEdit: boolean;
  /** Active board members for "Přiřadit"; without it the rows have no menu. */
  people?: BoardPerson[];
  /** Checkboxes for "Označit hotové" (the Deadlines page only, never on touch). */
  bulk?: boolean;
  labels: DeadlineListLabels;
}) {
  const [done, markDone] = useOptimistic(
    new Set<string>(),
    (current: Set<string>, ids: string[]) => {
      const next = new Set(current);
      for (const id of ids) next.add(id);
      return next;
    },
  );
  const [, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  function setStatus(ids: string[], status: "open" | "done" | "dismissed") {
    setError(null);
    startTransition(async () => {
      if (status !== "open") markDone(ids);
      const result = await setObligationStatusAction(
        { buildingId, obligationIds: ids, status },
        locale,
      );
      if (!result.ok) return setError(result.message);
      if (status !== "open") {
        setSelected(new Set());
        toast(result.message, { label: labels.undo, onClick: () => setStatus(ids, "open") });
      } else {
        toast(result.message);
      }
    });
  }

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /**
   * One row (C§25). From `sm` up it is a single line; below it a two-line
   * grid (design review M8, B-3): dot · title (2 lines) · ⋯, then the
   * dates on the left and [Hotovo] on the right, so the title keeps the
   * width of the screen.
   */
  const row = (r: DeadlineRow) => {
    const hidden = r.status === "dismissed";
    const isDone = r.status === "done" || hidden || done.has(r.id);
    return (
      // The board edge is rowEdgeClass("board"), written out so the
      // visibility-mark module (and its icons) stays out of this bundle.
      // The edge gets 10 px of air before the row's first control (N-6); the
      // id is the review page's link target (m-9).
      <li
        key={r.id}
        id={`deadline-${r.id}`}
        className={`grid scroll-mt-24 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-line py-2.5 sm:flex ${canEdit && !r.forOwners ? "row-edge-board pl-3" : ""}`}
      >
        {canEdit && bulk && !isDone ? (
          <input
            type="checkbox"
            className="size-4 shrink-0 max-sm:hidden pointer-coarse:hidden"
            checked={selected.has(r.id)}
            onChange={() => toggle(r.id)}
            aria-label={fill(labels.select, { title: r.title })}
          />
        ) : null}
        <span
          aria-hidden
          className={`mt-1.5 size-2.5 shrink-0 self-start rounded-full max-sm:col-start-1 max-sm:row-start-1 ${DOT[isDone ? "done" : r.tone]}`}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 max-sm:col-start-2 max-sm:row-start-1">
          <span
            className={`line-clamp-2 text-sm font-medium ${isDone ? "text-ink-muted line-through" : ""}`}
          >
            {r.title}
          </span>
          {r.source || r.pendingReview || canEdit ? (
            <span className="flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
              {r.source && r.sourceHref ? (
                <a
                  href={r.sourceHref}
                  className="min-w-0 underline-offset-2 hover:underline max-sm:line-clamp-1"
                >
                  {r.source}
                </a>
              ) : null}
              {r.pendingReview ? (
                <span className="badge badge-neutral">{labels.pendingReview}</span>
              ) : null}
              {canEdit ? (r.forOwners ? labels.marks.owners : labels.marks.board) : null}
            </span>
          ) : null}
        </span>
        <div className="flex items-center justify-between gap-3 max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2 sm:contents">
          <span className="flex shrink-0 items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0 sm:text-right">
            <span
              className={`text-sm font-semibold whitespace-nowrap ${r.tone === "overdue" && !isDone ? "text-danger-ink" : ""}`}
            >
              {r.relative}
            </span>
            <span className="text-caption whitespace-nowrap text-ink-muted tabular-nums">
              {r.absolute}
            </span>
          </span>
          <span className="flex items-center gap-2 sm:contents">
            {r.assignee ? (
              <span
                className="avatar size-6 shrink-0"
                title={fill(labels.assignedTo, { name: r.assignee.name })}
              >
                <span aria-hidden>{initials(r.assignee.name, "?")}</span>
                <span className="sr-only">
                  {fill(labels.assignedTo, { name: r.assignee.name })}
                </span>
              </span>
            ) : null}
            {canEdit ? (
              isDone ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => setStatus([r.id], "open")}
                >
                  {labels.reopen}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm pointer-coarse:min-h-11"
                  aria-label={fill(labels.markDoneFor, { title: r.title })}
                  onClick={() => setStatus([r.id], "done")}
                >
                  <Check aria-hidden strokeWidth={1.75} />
                  {labels.markDone}
                </button>
              )
            ) : null}
          </span>
        </div>
        {canEdit && people && !isDone ? (
          <span className="max-sm:col-start-3 max-sm:row-start-1 max-sm:self-start">
            <DeadlineMenu
              locale={locale}
              buildingId={buildingId}
              row={r}
              people={people}
              labels={labels}
              onReject={() => setStatus([r.id], "dismissed")}
            />
          </span>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {canEdit && selected.size > 0 ? (
        <div className="sticky top-(--topbar-height) z-(--z-nav) flex flex-wrap items-center gap-3 rounded-control border border-line bg-raised px-3 py-2 md:top-2">
          <span className="text-sm">{fill(labels.selected, { count: selected.size })}</span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setStatus([...selected], "done")}
          >
            {labels.markDoneSelected}
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => setSelected(new Set())}
          >
            {labels.clearSelection}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
      {sections.map((section) =>
        section.rows.length === 0 ? null : section.collapsed ? (
          <details key={section.id}>
            <summary className="cursor-pointer text-sm font-semibold text-ink-muted">
              {section.title}
            </summary>
            <ol className="mt-2 flex flex-col">{section.rows.map(row)}</ol>
          </details>
        ) : (
          <section
            key={section.id}
            aria-label={section.title ?? undefined}
            className="flex flex-col"
          >
            {section.title ? (
              <h2 className="pb-1 text-sm font-semibold">
                {section.title}{" "}
                <span className="font-normal text-ink-muted">· {section.rows.length}</span>
              </h2>
            ) : null}
            <ol className="flex flex-col">{section.rows.map(row)}</ol>
          </section>
        ),
      )}
    </div>
  );
}
