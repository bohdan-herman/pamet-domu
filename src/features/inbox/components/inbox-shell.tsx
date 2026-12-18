import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/routing";
import { fill, type InboxLabels } from "../labels";

/**
 * The inbox frame (04-screens § 11): the title with the page's primary
 * action, then the tabs Požadavky (with the unread count) | Oznámení as
 * links (each tab is its own URL). The frame takes the wide container
 * (design review M8, verdict (a)). With a thread open below 1280 px the
 * thread is its own page (M-3): the title stays for screen readers only,
 * the action and the tabs give their height to the conversation.
 */
export function InboxShell({
  locale,
  buildingId,
  tab,
  unread,
  action,
  labels,
  threadOpen = false,
  children,
}: {
  locale: Locale;
  buildingId: string;
  tab: "requests" | "announcements";
  unread: number;
  action: ReactNode;
  labels: InboxLabels;
  threadOpen?: boolean;
  children: ReactNode;
}) {
  const base = `/${locale}/b/${buildingId}/inbox`;
  return (
    <div data-wide className="flex flex-col gap-4">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${threadOpen ? "max-xl:sr-only" : ""}`}
      >
        <h1 className="text-heading font-semibold">{labels.title}</h1>
        {threadOpen ? <div className="max-xl:hidden">{action}</div> : action}
      </div>
      <nav
        aria-label={labels.tabs.label}
        className={`-mt-1 flex gap-5 border-b border-line ${threadOpen ? "max-xl:hidden" : ""}`}
      >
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
