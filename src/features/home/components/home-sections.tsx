import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { DeadlineRow } from "@/features/deadlines/components/deadline-list";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatWhen } from "@/lib/format";
import { typesetText } from "@/lib/typeset";
import { isBoard, type MemberViewer } from "@/server/auth/guards";
import { listAnnouncements } from "@/server/dal/announcements";
import { listRequests } from "@/server/dal/requests";
import { getBuildingMonthSpend } from "@/server/dal/usage";

/** How many rows the home shows per section; the section links to the rest. */
const HOME_ROWS = 3;
const TILE = {
  overdue: "bg-danger-subtle text-danger-ink",
  week: "bg-warning-subtle text-warning-ink",
  month: "bg-surface text-ink",
  later: "bg-surface text-ink",
  done: "bg-surface text-ink-muted",
} as const;

/** The owner's first line (04-screens § 3, P4): the next deadline that concerns her. */
export function NextDeadline({ row }: { row: DeadlineRow }) {
  return (
    <p className={`flex flex-col rounded-container border border-line px-4 py-3 ${TILE[row.tone]}`}>
      <span className="text-lead font-semibold">{row.title}</span>
      <span className="text-sm">
        {row.absolute} · {row.relative}
      </span>
    </p>
  );
}

/**
 * Requests on the home: the board's unread ones, an owner's own (replies
 * first, as unread). Each row opens its thread.
 */
export async function HomeRequests({ locale, viewer }: { locale: Locale; viewer: MemberViewer }) {
  const board = viewer.role === "board";
  const [t, i, page] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "Inbox" }),
    listRequests(viewer, { status: board ? "open" : null, category: null }),
  ]);
  const base = `/${locale}/b/${viewer.buildingId}/inbox`;
  const rows = (
    board
      ? page.items.filter((r) => r.unread)
      : [...page.items].sort((a, b) => Number(b.unread) - Number(a.unread))
  ).slice(0, HOME_ROWS);
  const now = new Date();
  return (
    <section aria-labelledby="home-requests" className="flex flex-col gap-2">
      <h2 id="home-requests" className="text-title font-semibold">
        {board ? t("requestsBoardTitle") : t("requestsOwnerTitle")}
      </h2>
      {rows.length === 0 ? (
        <p className="text-ink-muted">{board ? t("noUnread") : t("noOwnRequests")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`${base}/${row.id}`}
                className="grid grid-cols-[0.75rem_minmax(0,1fr)_auto] gap-x-2 rounded-control px-2 py-2.5 hover:bg-hover"
              >
                <span aria-hidden className="pt-1.5">
                  {row.unread ? <span className="block size-2 rounded-full bg-accent" /> : null}
                </span>
                <span className="min-w-0">
                  {row.unread ? <span className="sr-only">{i("row.unread")}: </span> : null}
                  <span
                    className={`block truncate text-sm ${row.unread ? "font-semibold" : "font-medium"}`}
                  >
                    {typesetText(locale, row.subject)}
                  </span>
                  <span className="block truncate text-caption text-ink-muted">
                    {board
                      ? [
                          row.authorName,
                          row.authorUnits ? i("row.unit", { units: row.authorUnits }) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : i(`status.${row.status}`)}
                  </span>
                </span>
                <time
                  dateTime={row.lastActivityAt.toISOString()}
                  className="text-caption text-ink-muted tabular-nums"
                >
                  {formatWhen(locale, row.lastActivityAt, now)}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href={base} className="text-sm text-accent-ink underline-offset-2 hover:underline">
        {t("allRequests")}
      </Link>
    </section>
  );
}

/** Current announcements (their "valid until" not passed), newest first. */
export async function HomeAnnouncements({
  locale,
  viewer,
  today,
}: {
  locale: Locale;
  viewer: MemberViewer;
  today: string;
}) {
  const [t, a, items] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "Announcements" }),
    listAnnouncements(viewer, { limit: HOME_ROWS, currentOn: today }),
  ]);
  return (
    <section aria-labelledby="home-announcements" className="flex flex-col gap-2">
      <h2 id="home-announcements" className="text-title font-semibold">
        {t("announcementsTitle")}
      </h2>
      {items.length === 0 ? (
        <p className="text-ink-muted">{t("noAnnouncements")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold">{typesetText(locale, item.title)}</p>
              <p className="line-clamp-3 text-sm whitespace-pre-wrap">{item.body}</p>
              <p className="text-caption text-ink-muted">
                {a("published", { date: formatDate(locale, item.publishedAt) })}
                {item.validUntil
                  ? ` · ${a("validUntil", { date: formatDate(locale, new Date(`${item.validUntil}T12:00:00Z`)) })}`
                  : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={`/${locale}/b/${viewer.buildingId}/inbox/announcements`}
        className="text-sm text-accent-ink underline-offset-2 hover:underline"
      >
        {t("allAnnouncements")}
      </Link>
    </section>
  );
}

/** "AI tento měsíc 1,84 US$" (board), linking to the usage page. */
export async function HomeSpend({ locale, viewer }: { locale: Locale; viewer: MemberViewer }) {
  if (!isBoard(viewer)) return null;
  const [t, spent] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getBuildingMonthSpend(viewer),
  ]);
  const usd = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (
    <section aria-labelledby="home-spend" className="flex flex-col gap-1">
      <h2 id="home-spend" className="text-title font-semibold">
        {t("aiSpendTitle")}
      </h2>
      <p className="text-lead tabular-nums">{usd.format(spent / 1_000_000)}</p>
      <Link
        href={`/${locale}/b/${viewer.buildingId}/settings/usage`}
        className="text-sm text-accent-ink underline-offset-2 hover:underline"
      >
        {t("aiSpendLink")}
      </Link>
    </section>
  );
}
