"use client";

import { ArrowRight, Check, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { Alert } from "@/components/ui/form-alert";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";
import type { DemoPersonaKey } from "@/lib/demo";
import { switchPersonaAction } from "../actions";

/** Carries "Teď jste …" across the full page load a switch makes (C§26 toast). */
const SWITCHED_KEY = "pd-demo-switched";
const NOTICE_MS = 5000;
const noticeListeners = new Set<() => void>();
const subscribeNotice = (listener: () => void) => {
  noticeListeners.add(listener);
  return () => void noticeListeners.delete(listener);
};
const readNotice = () => sessionStorage.getItem(SWITCHED_KEY);
const clearNotice = () => {
  sessionStorage.removeItem(SWITCHED_KEY);
  noticeListeners.forEach((listener) => listener());
};

export interface PersonaRow {
  key: DemoPersonaKey;
  name: string;
  /** "vlastnice jednotky 12" */
  title: string;
  /** "Vidí dokumenty pro vlastníky a dopisy pro jednotku 12." */
  sees: string;
  hint?: string;
  current: boolean;
}

/**
 * The demo strip (C§26, 28 px, every width): what this is, when it goes,
 * and the way to another persona. After a switch it also announces who
 * the visitor is now, in its own status region, for five seconds.
 */
export function DemoStrip({
  locale,
  buildingId,
  text,
  switchLabel,
}: {
  locale: Locale;
  buildingId: string;
  text: string;
  switchLabel: string;
}) {
  const pathname = usePathname();
  const notice = useSyncExternalStore(subscribeNotice, readNotice, () => null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(clearNotice, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const picker = `/${locale}/demo/${buildingId}?from=${encodeURIComponent(pathname)}`;
  return (
    <div className="flex h-7 items-center justify-between gap-3 border-b border-line bg-accent-subtle px-4 text-caption text-accent-ink md:px-6">
      <p className="truncate">
        {/* The notice takes the strip's place for five seconds: on a phone both would not fit. */}
        <span role="status" className="font-semibold">
          {notice}
        </span>
        {notice ? null : text}
      </p>
      <Link href={picker} className="shrink-0 font-medium underline underline-offset-2">
        {switchLabel}
      </Link>
    </div>
  );
}

/**
 * The persona rows (04-screens § 2, C§26): one bordered list, the current
 * persona marked. Choosing a row switches the session and opens the same
 * section as the new persona, or the building's home when they may not
 * see it.
 */
export function PersonaSwitcher({
  locale,
  buildingId,
  from,
  rows,
  currentLabel,
  compact = false,
}: {
  locale: Locale;
  buildingId: string;
  /** The page to come back to; the sidebar passes none and uses the current one. */
  from?: string;
  rows: PersonaRow[];
  currentLabel: string;
  compact?: boolean;
}) {
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<DemoPersonaKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageshowReset(() => setChosen(null));

  const choose = (persona: DemoPersonaKey) => {
    setChosen(persona);
    setError(null);
    startTransition(async () => {
      const result = await switchPersonaAction({
        locale,
        buildingId,
        persona,
        from: from ?? pathname,
      });
      if (!result.ok) {
        setChosen(null);
        setError(result.message);
        return;
      }
      sessionStorage.setItem(SWITCHED_KEY, result.message);
      // A full load: every server component must render as the new persona.
      // Only a same-origin path: never follow an absolute or protocol-relative URL.
      if (!/^\/(?![/\\])/.test(result.href)) {
        setChosen(null);
        return;
      }
      window.location.assign(result.href);
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-line rounded-container border border-line bg-surface">
        {rows.map((row, index) => (
          <li key={row.key}>
            <button
              type="button"
              autoFocus={!compact && index === 0}
              onClick={() => choose(row.key)}
              aria-busy={pending && chosen === row.key ? true : undefined}
              aria-disabled={pending ? true : undefined}
              className={`flex w-full items-center gap-3 text-left hover:bg-accent-subtle focus-visible:bg-accent-subtle ${
                compact ? "min-h-(--tap-min) px-2.5 py-1.5" : "min-h-16 px-4 py-3"
              }`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={compact ? "text-sm font-medium" : "font-semibold"}>
                  {row.name}
                  <span className="font-normal text-ink-muted"> – {row.title}</span>
                </span>
                {compact ? null : (
                  <span className="text-sm text-ink-muted">
                    {row.sees}
                    {row.hint ? <span className="block text-accent-ink">{row.hint}</span> : null}
                  </span>
                )}
              </span>
              {pending && chosen === row.key ? (
                <LoaderCircle aria-hidden className="spinner size-4 shrink-0" strokeWidth={1.75} />
              ) : row.current ? (
                <span className="flex shrink-0 items-center gap-1 text-caption text-ink-muted">
                  <Check aria-hidden className="size-4" strokeWidth={1.75} />
                  {currentLabel}
                </span>
              ) : (
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                />
              )}
            </button>
          </li>
        ))}
      </ul>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
