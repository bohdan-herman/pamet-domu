import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  Ellipsis,
  FileSignature,
  FileText,
  Gavel,
  House,
  Inbox,
  Lock,
  LogOut,
  MessageCircleQuestion,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountMenu, type AccountMenuLabels } from "@/components/account-menu";
import { NavKeys } from "@/components/nav-keys";
import { NavLink } from "@/components/nav-link";
import { Wordmark } from "@/components/wordmark";
import { signOut } from "@/features/auth/actions";
import type { Locale } from "@/i18n/routing";

export interface AppFrameLabels {
  main: string;
  skip: string;
  home: string;
  ask: string;
  documents: string;
  review: string;
  /** The rail's one-word label for review ("Kontrola"; m-16). */
  reviewShort: string;
  /** "{count} čeká" for screen readers next to the review count. */
  reviewCount: string;
  /** "po termínu" for screen readers next to the deadlines dot. */
  overdue: string;
  inbox: string;
  /** "{count} nepřečtené" for screen readers next to the plain count. */
  unread: string;
  deadlines: string;
  registers: string;
  resolutions: string;
  contracts: string;
  inspections: string;
  more: string;
  boardOnly: string;
  settings: string;
  signOut: string;
  otherBuildings: string;
  role: string;
  /** "Brno · 48 jednotek · výbor" */
  summary: string;
  account: AccountMenuLabels;
}

/**
 * The app frame (C§19, 02-design-system § 4): sidebar ≥ 1280 px, rail
 * 768–1279 px, top bar + tab bar on phones. Every width shows who is signed
 * in and offers sign-out without scrolling (design review M1, M-1): the
 * sidebar in its footer, the rail and the phone top bar in the account menu.
 * M2 adds Documents, M3 Ask, M4 review, deadlines and the registers, M5
 * Požadavky with its unread count (a plain number in the sidebar and the
 * tab, a dot on the rail). Phones get five tabs: Přehled, Zeptat se,
 * Dokumenty, Požadavky and "Více" with everything else. In a demo copy
 * (M7, C§26) the strip sits above every width's content and the sidebar
 * gets the demo box with the persona rows.
 */
interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
  exact: boolean;
  board?: boolean;
  count?: number;
  /** Screen-reader template for the count ("{count} nepřečtené"). */
  countLabel?: string;
  /** A danger dot (an overdue deadline). */
  alert?: boolean;
  /** A shorter label for the 72 px rail. */
  short?: string;
}

export function AppFrame({
  locale,
  building,
  user,
  buildingCount,
  isBoard,
  unreadRequests,
  marks = { toReview: 0, overdue: false },
  labels,
  demo,
  children,
}: {
  locale: Locale;
  building: { id: string; name: string };
  isBoard: boolean;
  unreadRequests: number;
  /** The review count and the overdue-deadline dot (m-11). */
  marks?: { toReview: number; overdue: boolean };
  user: { name: string; email: string };
  buildingCount: number;
  labels: AppFrameLabels;
  demo?: { strip: ReactNode; box: ReactNode };
  children: ReactNode;
}) {
  const base = `/${locale}/b/${building.id}`;
  const visible = (list: Item[]) => list.filter((item) => isBoard || !item.board);
  const primary = visible([
    { href: base, label: labels.home, icon: House, exact: true },
    { href: `${base}/ask`, label: labels.ask, icon: MessageCircleQuestion, exact: false },
    { href: `${base}/documents`, label: labels.documents, icon: FileText, exact: false },
    {
      href: `${base}/review`,
      label: labels.review,
      icon: ClipboardCheck,
      exact: false,
      board: true,
      count: marks.toReview,
      countLabel: labels.reviewCount,
      short: labels.reviewShort,
    },
    {
      href: `${base}/inbox`,
      label: labels.inbox,
      icon: Inbox,
      exact: false,
      count: unreadRequests,
      countLabel: labels.unread,
    },
    {
      href: `${base}/deadlines`,
      label: labels.deadlines,
      icon: CalendarClock,
      exact: false,
      alert: marks.overdue,
    },
  ]);
  const registers = visible([
    { href: `${base}/registers/resolutions`, label: labels.resolutions, icon: Gavel, exact: false },
    {
      href: `${base}/registers/contracts`,
      label: labels.contracts,
      icon: FileSignature,
      exact: false,
      board: true,
    },
    {
      href: `${base}/registers/inspections`,
      label: labels.inspections,
      icon: ShieldCheck,
      exact: false,
    },
  ]);
  const settings: Item = {
    href: `${base}/settings`,
    label: labels.settings,
    icon: Settings,
    exact: false,
  };
  const items = [...primary, ...registers, settings];
  const tabs = primary.filter(
    (item) => !item.href.endsWith("/review") && !item.href.endsWith("/deadlines"),
  );
  const moreHref = `${base}/more`;
  const moreAlso = [`${base}/review`, `${base}/deadlines`, `${base}/registers`, `${base}/settings`];
  const unread = (count: number | undefined, template = labels.unread) =>
    count ? <span className="sr-only">, {template.replace("{count}", String(count))}</span> : null;
  const overdue = (alert: boolean | undefined) =>
    alert ? <span className="sr-only">, {labels.overdue}</span> : null;
  const sidebarItem = ({
    href,
    label,
    icon: Icon,
    exact,
    board,
    count,
    countLabel,
    alert,
  }: Item) => (
    <NavLink key={href} href={href} exact={exact} className="navitem">
      <Icon aria-hidden strokeWidth={1.75} />
      {label}
      {count ? (
        <span aria-hidden className="ml-auto text-caption tabular-nums">
          {count}
        </span>
      ) : null}
      {alert ? <span aria-hidden className="ml-auto size-2 rounded-full bg-danger" /> : null}
      {unread(count, countLabel)}
      {overdue(alert)}
      {board && href.includes("/registers/") ? (
        <Lock
          aria-label={labels.boardOnly}
          className="ml-auto size-3.5! text-ink-muted"
          strokeWidth={1.75}
        />
      ) : null}
    </NavLink>
  );
  const account = (placement: "bar" | "rail") => (
    <AccountMenu
      locale={locale}
      user={user}
      allBuildings={buildingCount > 1}
      placement={placement}
      labels={placement === "rail" ? labels.account : { ...labels.account, short: undefined }}
    />
  );

  return (
    <div
      data-demo={demo ? "" : undefined}
      className="app-frame min-h-dvh print:hidden md:grid md:grid-cols-[var(--rail-width)_minmax(0,1fr)] xl:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]"
    >
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-overlay) focus:rounded-control focus:bg-raised focus:px-3 focus:py-2"
      >
        {labels.skip}
      </a>

      <NavKeys base={base} board={isBoard} />

      {/* Sidebar (≥ 1280 px) */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-line bg-surface px-3 py-4 xl:flex">
        <div className="px-2.5">
          <Wordmark locale={locale} inApp />
        </div>
        <div className="px-2.5">
          <p className="text-sm font-semibold text-balance">{building.name}</p>
          <p className="text-caption text-ink-muted">{labels.summary}</p>
        </div>
        <nav aria-label={labels.main} className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {primary.map(sidebarItem)}
          <p className="px-2.5 pt-4 pb-1 text-caption font-medium text-ink-muted">
            {labels.registers}
          </p>
          {registers.map(sidebarItem)}
          <div className="pt-4">{sidebarItem(settings)}</div>
        </nav>
        {demo?.box}
        <div className="flex flex-col gap-0.5">
          <div className="px-2.5 pb-2">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-caption text-ink-muted">{user.email}</p>
          </div>
          <Link href={`/${locale}/b?choose`} className="navitem">
            <Building2 aria-hidden strokeWidth={1.75} />
            {labels.otherBuildings}
          </Link>
          <form action={signOut}>
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" className="navitem w-full">
              <LogOut aria-hidden strokeWidth={1.75} />
              {labels.signOut}
            </button>
          </form>
        </div>
      </aside>

      {/* Rail (768–1279 px) */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-2 border-r border-line bg-surface px-1.5 py-3 md:flex xl:hidden">
        <nav aria-label={labels.main} className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {items.map(({ href, label, short, icon: Icon, exact, count, countLabel, alert }) => (
            <NavLink key={href} href={href} exact={exact} className="railitem relative">
              <Icon aria-hidden strokeWidth={1.75} />
              {short ? (
                <>
                  <span aria-hidden>{short}</span>
                  <span className="sr-only">{label}</span>
                </>
              ) : (
                label
              )}
              {count || alert ? (
                <span
                  aria-hidden
                  className={`absolute top-2 right-3 size-2 rounded-full ${alert ? "bg-danger" : "bg-accent"}`}
                />
              ) : null}
              {unread(count, countLabel)}
              {overdue(alert)}
            </NavLink>
          ))}
        </nav>
        {account("rail")}
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* The demo strip stays in view with the phone top bar (C§26; M8 m-17). */}
        <div className="max-md:sticky max-md:top-0 max-md:z-(--z-nav)">
          {demo?.strip}
          {/* Phone top bar */}
          <header className="flex h-(--topbar-height) items-center justify-between gap-3 border-b border-line bg-canvas pr-1 pl-4 md:hidden">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{building.name}</p>
              <p className="truncate text-caption text-ink-muted">{labels.role}</p>
            </div>
            {account("bar")}
          </header>
        </div>
        <header className="hidden items-baseline border-b border-line px-6 py-3 md:flex xl:hidden">
          <p className="text-sm font-semibold">{building.name}</p>
          <p className="ml-3 text-caption text-ink-muted">{labels.summary}</p>
        </header>

        <main
          id="content"
          className="mx-auto w-full max-w-content flex-1 px-4 pt-6 has-[[data-wide]]:max-w-wide pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+1.5rem)] md:px-6 md:pb-10 xl:px-10 xl:pt-8"
        >
          {children}
        </main>
      </div>

      {/* Phone tab bar */}
      <nav
        aria-label={labels.main}
        className="fixed inset-x-0 bottom-0 z-(--z-nav) flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {tabs.map(({ href, label, icon: Icon, exact, count, countLabel }) => (
          <NavLink key={href} href={href} exact={exact} className="tabitem relative">
            <Icon aria-hidden strokeWidth={1.75} />
            {label}
            {count ? (
              <span
                aria-hidden
                className="absolute top-1.5 left-1/2 ml-2 min-w-4 rounded-full bg-accent px-1 text-center text-caption leading-4 font-semibold text-on-accent tabular-nums"
              >
                {count > 99 ? "99+" : count}
              </span>
            ) : null}
            {unread(count, countLabel)}
          </NavLink>
        ))}
        <NavLink href={moreHref} also={moreAlso} className="tabitem">
          <Ellipsis aria-hidden strokeWidth={1.75} />
          {labels.more}
        </NavLink>
      </nav>
    </div>
  );
}
