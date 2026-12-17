"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { loadOlderConversationsAction } from "../actions";

/**
 * "Starší otázky" under the history popover (QA GAP-3): older pages of the
 * asker's conversations, appended in place; keyset cursors from the server.
 */
export function HistoryMore({
  locale,
  buildingId,
  base,
  cursor,
  currentId,
  labels,
}: {
  locale: "cs" | "en";
  buildingId: string;
  base: string;
  cursor: string | null;
  currentId: string | null;
  labels: { older: string };
}) {
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const [next, setNext] = useState(cursor);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const load = () =>
    startTransition(async () => {
      if (!next) return;
      const page = await loadOlderConversationsAction({ buildingId, cursor: next }, locale);
      if (!page.ok) {
        setError(page.message);
        return;
      }
      setError(null);
      setItems((all) => [...all, ...page.items.filter((i) => !all.some((a) => a.id === i.id))]);
      setNext(page.nextCursor);
    });

  return (
    <>
      {items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`${base}/${item.id}`}
                className="block truncate rounded-control px-2.5 py-2 text-sm hover:bg-hover"
                aria-current={item.id === currentId ? "page" : undefined}
              >
                {item.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="px-2.5 py-1 text-caption text-danger-ink">
          {error}
        </p>
      ) : null}
      {next ? (
        <button
          type="button"
          className="btn btn-quiet btn-sm w-full justify-start"
          onClick={load}
          aria-busy={pending || undefined}
          disabled={pending}
        >
          {labels.older}
        </button>
      ) : null}
    </>
  );
}
