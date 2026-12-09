import { Building2, FileText, House, LogOut, MessageCircleQuestion, Settings } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountMenu, type AccountMenuLabels } from "@/components/account-menu";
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
 * M2 adds Documents, M3 Ask; Inbox comes with M5.
 */
export function AppFrame({
  locale,
  building,
  user,
  buildingCount,
  labels,
  children,
}: {
  locale: Locale;
  building: { id: string; name: string };
  user: { name: string; email: string };
  buildingCount: number;
  labels: AppFrameLabels;
  children: ReactNode;
}) {
  const base = `/${locale}/b/${building.id}`;
  const items = [
    { href: base, label: labels.home, icon: House, exact: true },
    { href: `${base}/ask`, label: labels.ask, icon: MessageCircleQuestion, exact: false },
    { href: `${base}/documents`, label: labels.documents, icon: FileText, exact: false },
    { href: `${base}/settings`, label: labels.settings, icon: Settings, exact: false },
  ];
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
    <div className="min-h-dvh print:hidden md:grid md:grid-cols-[var(--rail-width)_minmax(0,1fr)] xl:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-overlay) focus:rounded-control focus:bg-raised focus:px-3 focus:py-2"
      >
        {labels.skip}
      </a>

      {/* Sidebar (≥ 1280 px) */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-line bg-surface px-3 py-4 xl:flex">
        <div className="px-2.5">
          <Wordmark locale={locale} inApp />
        </div>
        <div className="px-2.5">
          <p className="text-sm font-semibold text-balance">{building.name}</p>
          <p className="text-caption text-ink-muted">{labels.summary}</p>
        </div>
        <nav aria-label={labels.main} className="flex flex-1 flex-col gap-0.5">
          {items.map(({ href, label, icon: Icon, exact }) => (
            <NavLink key={href} href={href} exact={exact} className="navitem">
              <Icon aria-hidden strokeWidth={1.75} />
              {label}
            </NavLink>
          ))}
        </nav>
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
        <nav aria-label={labels.main} className="flex flex-1 flex-col gap-1">
          {items.map(({ href, label, icon: Icon, exact }) => (
            <NavLink key={href} href={href} exact={exact} className="railitem">
              <Icon aria-hidden strokeWidth={1.75} />
              {label}
            </NavLink>
          ))}
        </nav>
        {account("rail")}
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Phone top bar */}
        <header className="sticky top-0 z-(--z-nav) flex h-(--topbar-height) items-center justify-between gap-3 border-b border-line bg-canvas pr-1 pl-4 md:hidden">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{building.name}</p>
            <p className="truncate text-caption text-ink-muted">{labels.role}</p>
          </div>
          {account("bar")}
        </header>
        <header className="hidden items-baseline border-b border-line px-6 py-3 md:flex xl:hidden">
          <p className="text-sm font-semibold">{building.name}</p>
          <p className="ml-3 text-caption text-ink-muted">{labels.summary}</p>
        </header>

        <main
          id="content"
          className="mx-auto w-full max-w-content flex-1 px-4 pt-6 pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+1.5rem)] md:px-6 md:pb-10 xl:px-10 xl:pt-8"
        >
          {children}
        </main>
      </div>

      {/* Phone tab bar */}
      <nav
        aria-label={labels.main}
        className="fixed inset-x-0 bottom-0 z-(--z-nav) flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {items.map(({ href, label, icon: Icon, exact }) => (
          <NavLink key={href} href={href} exact={exact} className="tabitem">
            <Icon aria-hidden strokeWidth={1.75} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
