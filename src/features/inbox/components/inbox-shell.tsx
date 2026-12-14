import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/routing";
import { fill, type InboxLabels } from "../labels";

/**
 * The inbox frame (04-screens § 11): the title with the page's primary
 * action, then the tabs Požadavky (with the unread count) | Oznámení as
 * links (each tab is its own URL).
 */
export function InboxShell({
  locale,
  buildingId,
  tab,
  unread,
  action,
  labels,
  children,
}: {
  locale: Locale;
  buildingId: string;
  tab: "requests" | "announcements";
  unread: number;
  action: ReactNode;
  labels: InboxLabels;
  children: ReactNode;
}) {
  const base = `/${locale}/b/${buildingId}/inbox`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-heading font-semibold">{labels.title}</h1>
        {action}
      </div>
      <nav aria-label={labels.tabs.label} className="-mt-1 flex gap-5 border-b border-line">
        <Link href={base} className="tab" aria-current={tab === "requests" ? "page" : undefined}>
          {labels.tabs.requests}
          {unread > 0 ? (
            <span className="ml-1.5 text-ink-muted">
              {fill(labels.tabs.unread, { count: unread })}
            </span>
          ) : null}
        </Link>
        <Link
          href={`${base}/announcements`}
          className="tab"
          aria-current={tab === "announcements" ? "page" : undefined}
        >
          {labels.tabs.announcements}
        </Link>
      </nav>
      {children}
    </div>
  );
}
