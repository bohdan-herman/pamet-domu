"use client";

import { Check, FileText, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
} from "react";
import { toast } from "@/components/ui/toaster";
import type { Badge, ReviewStatus } from "@/lib/extraction";
import type { EditInput } from "@/lib/field-value";
import type { Locale } from "@/i18n/routing";
import {
  confirmVerifiedAction,
  resetFieldsAction,
  reviewFieldAction,
  type ReviewSuccess,
} from "../actions";

export interface ReviewRow {
  id: string;
  /** "Usnesení č. 3" */
  entity: string;
  /** "Znění" */
  label: string;
  display: string;
  /** The model's value before a board edit, formatted. */
  original: string | null;
  input: EditInput;
  editText: string;
  editUnit?: string;
  options: { value: string; label: string }[];
  quote: string | null;
  page: number | null;
  /** The viewer at the quote's page with the passage marked. */
  href: string | null;
  badge: Badge;
  /** One sentence: how the value was checked. */
  detail: string;
  status: ReviewStatus;
  reviewedBy: string | null;
}

export interface ReviewFieldsLabels {
  fields: string;
  groups: Record<Badge | "done", string>;
  badges: Record<Badge, string>;
  confirm: string;
  edit: string;
  reject: string;
  save: string;
  cancel: string;
  undo: string;
  restore: string;
  /** "Původní hodnota: {value}" */
  original: string;
  /** "Potvrdil(a) {name}" */
  confirmedBy: string;
  confirmed: string;
  rejected: string;
  /** "s. {page}" */
  page: string;
  /** "Otevřít s. {page}": contains the visible "s. {page}" (WCAG 2.5.3) */
  openPage: string;
  fullQuote: string;
  /** "Potvrdit {count} ověřených" (an ICU template, filled by the server per count). */
  confirmAll: string;
  keyboard: string;
  saveFailed: string;
  show: string;
  /** "Nová hodnota pro {label}" */
  valueLabel: string;
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

const BADGE_CLASS: Record<Badge, string> = {
  verified: "badge badge-success",
  citation: "badge badge-info",
  unverified: "badge badge-danger",
  edited: "badge badge-neutral",
};
const GROUP_ORDER: Badge[] = ["verified", "citation", "unverified", "edited"];

type Change = { id: string; status: ReviewStatus };

/**
 * The extracted fields of one document (C§23, 04-screens § 8): grouped by
 * verification, each with its quote and page, confirmed / edited /
 * rejected one by one or the deterministic ones in bulk. Changes are
 * optimistic; a failed save puts the row back and says so inline.
 */
export function ReviewFields({
  locale,
  buildingId,
  documentId,
  rows,
  bulkCount,
  deadlinesHref,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  documentId: string;
  rows: ReviewRow[];
  /** Pending, deterministically verified fields ("Potvrdit 4 ověřené"). */
  bulkCount: number;
  deadlinesHref: string;
  labels: ReviewFieldsLabels;
}) {
  const router = useRouter();
  const [optimistic, apply] = useOptimistic(rows, (current: ReviewRow[], changes: Change[]) =>
    current.map((row) => {
      const change = changes.find((c) => c.id === row.id);
      return change ? { ...row, status: change.status } : row;
    }),
  );
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [active, setActive] = useState(0);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const listRef = useRef<HTMLOListElement>(null);

  // J / K work from page load (design review M8 m-9): outside the list and
  // any field, the first press focuses the current row; inside the list
  // the list's own handler takes over.
  useEffect(() => {
    function onPageKey(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "j" && event.key !== "k") return;
      const target = event.target;
      if (
        target instanceof Element &&
        (listRef.current?.contains(target) ||
          target.closest("input, textarea, select, [contenteditable], dialog"))
      ) {
        return;
      }
      const row = rowRefs.current[active] ?? rowRefs.current.find(Boolean);
      if (!row) return;
      event.preventDefault();
      row.focus();
    }
    document.addEventListener("keydown", onPageKey);
    return () => document.removeEventListener("keydown", onPageKey);
  }, [active]);

  const ordered = [
    ...GROUP_ORDER.flatMap((badge) =>
      optimistic.filter((r) => r.status === "pending" && r.badge === badge),
    ),
    ...optimistic.filter((r) => r.status !== "pending"),
  ];

  // The toaster keeps three (C§9): the result with its [Zpět] goes last so
  // created deadlines never push it out; they also appear in the
  // "Vytvořené termíny" list on the page.
  function announce(result: ReviewSuccess, undo?: () => void) {
    for (const line of result.deadlines) {
      toast(line, { label: labels.show, onClick: () => router.push(deadlinesHref) });
    }
    toast(result.message, undo ? { label: labels.undo, onClick: undo } : undefined);
  }

  function run(
    changes: Change[],
    action: () => Promise<ReviewSuccess | { ok: false; message: string }>,
    undo?: (result: ReviewSuccess) => () => void,
  ) {
    const ids = changes.map((c) => c.id);
    setErrors((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))),
    );
    startTransition(async () => {
      apply(changes);
      const result = await action();
      if (!result.ok) {
        setErrors((prev) => ({
          ...prev,
          ...Object.fromEntries(ids.map((id) => [id, result.message])),
        }));
        return;
      }
      announce(result, undo?.(result));
    });
  }

  const decide = (row: ReviewRow, action: "confirm" | "reject" | "reset") =>
    run(
      [
        {
          id: row.id,
          status: action === "confirm" ? "confirmed" : action === "reject" ? "rejected" : "pending",
        },
      ],
      () => reviewFieldAction({ buildingId, fieldId: row.id, action }, locale),
      action === "reset" ? undefined : () => () => decide(row, "reset"),
    );

  const saveEdit = (row: ReviewRow, text: string, unit: string | undefined) => {
    setEditing(null);
    run([{ id: row.id, status: "confirmed" }], () =>
      reviewFieldAction({ buildingId, fieldId: row.id, action: "edit", text, unit }, locale),
    );
  };

  const confirmAll = () => {
    const changes = optimistic
      .filter((r) => r.status === "pending" && r.badge === "verified")
      .map((r) => ({ id: r.id, status: "confirmed" as const }));
    if (changes.length === 0) return;
    run(
      changes,
      () => confirmVerifiedAction({ buildingId, documentId }, locale),
      (result) => () =>
        startTransition(async () => {
          const undone = await resetFieldsAction(
            { buildingId, documentId, fieldIds: result.fieldIds ?? [] },
            locale,
          );
          toast(undone.message);
        }),
    );
  };

  function focusRow(index: number) {
    const next = Math.max(0, Math.min(ordered.length - 1, index));
    setActive(next);
    rowRefs.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLOListElement>) {
    if (event.target !== event.currentTarget && !(event.target instanceof HTMLLIElement)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const row = ordered[active];
    const key = event.key;
    if (key === "j" || key === "ArrowDown") focusRow(active + 1);
    else if (key === "k" || key === "ArrowUp") focusRow(active - 1);
    else if (key === "C" && event.shiftKey) confirmAll();
    else if (!row) return;
    else if (key === "c" && row.status === "pending") decide(row, "confirm");
    else if (key === "x" && row.status === "pending") decide(row, "reject");
    else if (key === "e") setEditing(row.id);
    else if (key === "Enter" && row.href) router.push(row.href);
    else return;
    event.preventDefault();
  }

  let lastGroup: string | null = null;
  return (
    <section
      aria-labelledby="review-fields"
      className={`flex flex-col gap-3 ${bulkCount > 0 ? "max-md:pb-14" : ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="review-fields" className="text-title font-semibold">
          {labels.fields}
        </h2>
        {bulkCount > 0 ? (
          <div className="max-md:hidden">
            <button type="button" className="btn btn-primary" onClick={confirmAll}>
              <Check aria-hidden strokeWidth={1.75} />
              {labels.confirmAll}
            </button>
          </div>
        ) : null}
      </div>
      <ol ref={listRef} className="flex flex-col" onKeyDown={onKeyDown} aria-label={labels.fields}>
        {ordered.map((row, index) => {
          const group = row.status === "pending" ? row.badge : "done";
          const header =
            group !== lastGroup ? (
              <li
                key={`g-${group}`}
                aria-hidden
                className="pt-4 pb-1 text-caption font-medium text-ink-muted first:pt-0"
              >
                {labels.groups[group]}
              </li>
            ) : null;
          lastGroup = group;
          return [
            header,
            <li
              key={row.id}
              ref={(node) => {
                rowRefs.current[index] = node;
              }}
              tabIndex={index === active ? 0 : -1}
              onFocus={() => setActive(index)}
              aria-label={`${row.entity} · ${row.label}: ${row.display}`}
              className={`flex flex-col gap-1.5 border-b border-line py-3 pl-3 outline-offset-2 focus-visible:bg-subtle sm:grid sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-x-4 ${
                row.status === "pending"
                  ? "border-l-2 border-l-line-strong [border-left-style:dashed]"
                  : row.status === "confirmed"
                    ? "border-l-2 border-l-success"
                    : "border-l-2 border-l-transparent text-ink-faint"
              }`}
            >
              <p className="text-sm text-ink-muted">
                <span className="block text-caption">{row.entity}</span>
                {row.label}
              </p>
              <div className="flex min-w-0 flex-col gap-1.5">
                {editing === row.id ? (
                  <EditForm
                    row={row}
                    labels={labels}
                    onSave={saveEdit}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-sm font-semibold tabular-nums ${row.status === "rejected" ? "line-through" : ""}`}
                    >
                      {row.display}
                    </span>
                    <span className={BADGE_CLASS[row.badge]}>{labels.badges[row.badge]}</span>
                    {row.original !== null ? (
                      <span className="text-caption text-ink-muted">
                        {fill(labels.original, { value: row.original })}
                      </span>
                    ) : null}
                  </p>
                )}
                {row.quote && row.status !== "confirmed" ? (
                  <Quote text={row.quote} more={labels.fullQuote} />
                ) : null}
                {row.status === "pending" ? (
                  <p className="text-caption text-ink-muted">{row.detail}</p>
                ) : null}
                {/* Four actions fit 343 px on phones (design review M8, p-1). */}
                <div className="flex flex-wrap items-center gap-x-1 gap-y-1 sm:gap-x-2">
                  {row.status === "pending" && editing !== row.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm max-sm:px-2"
                        onClick={() => decide(row, "confirm")}
                      >
                        <Check aria-hidden strokeWidth={1.75} />
                        {labels.confirm}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm max-sm:px-2"
                        onClick={() => setEditing(row.id)}
                      >
                        <Pencil aria-hidden strokeWidth={1.75} />
                        {labels.edit}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm max-sm:px-2"
                        onClick={() => decide(row, "reject")}
                      >
                        <X aria-hidden strokeWidth={1.75} />
                        {labels.reject}
                      </button>
                    </>
                  ) : row.status !== "pending" ? (
                    <p className="text-caption text-ink-muted">
                      {row.status === "confirmed"
                        ? row.reviewedBy
                          ? fill(labels.confirmedBy, { name: row.reviewedBy })
                          : labels.confirmed
                        : labels.rejected}
                      {" · "}
                      <button
                        type="button"
                        className="underline underline-offset-2"
                        onClick={() => decide(row, "reset")}
                      >
                        {labels.restore}
                      </button>
                    </p>
                  ) : null}
                  {row.href && row.page ? (
                    <a
                      href={row.href}
                      className="btn btn-quiet btn-sm max-sm:px-2"
                      aria-label={fill(labels.openPage, { page: row.page })}
                    >
                      <FileText aria-hidden strokeWidth={1.75} />
                      {/* Phones: icon + number, so the four actions keep one line (p-1). */}
                      <span className="max-sm:hidden">{fill(labels.page, { page: row.page })}</span>
                      <span className="sm:hidden">{row.page}</span>
                    </a>
                  ) : null}
                </div>
                {errors[row.id] ? (
                  <p role="alert" className="field-error">
                    {errors[row.id]}
                  </p>
                ) : null}
              </div>
            </li>,
          ];
        })}
      </ol>
      {bulkCount > 0 ? (
        // Phones: the bulk action stays at hand above the tab bar (m-9). Fixed,
        // not sticky, with room left under the list (pb-14), so it never
        // covers the last row's links once scrolled to the end.
        <div className="fixed inset-x-4 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+0.5rem)] z-(--z-nav) md:hidden">
          <button type="button" className="btn btn-primary w-full" onClick={confirmAll}>
            <Check aria-hidden strokeWidth={1.75} />
            {labels.confirmAll}
          </button>
        </div>
      ) : null}
      <p className="hidden text-caption text-ink-muted md:block">{labels.keyboard}</p>
    </section>
  );
}

/** A quote clamped to three lines with "Celý citát" (C§23 edge: 300 characters). */
function Quote({ text, more }: { text: string; more: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 240;
  return (
    <div className="flex flex-col items-start gap-0.5">
      <blockquote className={`quote text-sm ${long && !open ? "line-clamp-3" : ""}`}>
        „{text}“
      </blockquote>
      {long && !open ? (
        <button
          type="button"
          className="text-caption text-accent-ink underline underline-offset-2"
          onClick={() => setOpen(true)}
        >
          {more}
        </button>
      ) : null}
    </div>
  );
}

function EditForm({
  row,
  labels,
  onSave,
  onCancel,
}: {
  row: ReviewRow;
  labels: ReviewFieldsLabels;
  onSave: (row: ReviewRow, text: string, unit: string | undefined) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(row.editText);
  const [unit, setUnit] = useState(row.editUnit);
  const label = fill(labels.valueLabel, { label: row.label });
  const { input } = row;
  const control =
    input.type === "date" ? (
      <input
        type="date"
        className="input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
      />
    ) : input.type === "select" || input.type === "boolean" ? (
      <select
        className="input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
      >
        {row.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ) : input.type === "period" ? (
      <span className="flex gap-2">
        <input
          className="input w-24"
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={label}
        />
        <select
          className="input"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          aria-label={label}
        >
          {row.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    ) : input.type === "number" ? (
      <span className="flex items-center gap-2">
        <input
          className="input w-40 text-right tabular-nums"
          inputMode={input.decimals ? "decimal" : "numeric"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={label}
        />
        {input.suffix ? <span className="text-sm text-ink-muted">{input.suffix}</span> : null}
      </span>
    ) : input.multiline ? (
      <textarea
        className="input min-h-24 py-2"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
      />
    ) : (
      <input
        className="input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
      />
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(row, text, unit);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      {control}
      <button type="submit" className="btn btn-primary btn-sm">
        {labels.save}
      </button>
      <button type="button" className="btn btn-quiet btn-sm" onClick={onCancel}>
        {labels.cancel}
      </button>
    </form>
  );
}
