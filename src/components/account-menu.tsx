import { Building2, Languages, LogOut } from "lucide-react";
import Link from "next/link";
import { LocaleSwitch } from "@/components/locale-switch";
import { signOut } from "@/features/auth/actions";
import type { Locale } from "@/i18n/routing";
import { initials } from "@/lib/initials";

export interface AccountMenuLabels {
  account: string;
  /** Shown under the avatar in the rail, whose items always carry a label. */
  short?: string;
  allBuildings: string;
  language: string;
  signOut: string;
}

/**
 * The account menu (C§19, design review M1, M-1): the initials avatar opens
 * the name, e-mail, "Všechny domy", the other language and sign-out. A
 * native popover: no JavaScript, light dismiss and Esc for free, a menu
 * anchored to the avatar on pointer screens and a bottom sheet on touch
 * (components.css). `placement` names the anchor: one per frame position.
 */
export function AccountMenu({
  locale,
  user,
  allBuildings,
  placement,
  labels,
}: {
  locale: Locale;
  user: { name: string; email: string };
  allBuildings: boolean;
  placement: "bar" | "rail";
  labels: AccountMenuLabels;
}) {
  const id = `account-menu-${placement}`;
  const other: Locale = locale === "cs" ? "en" : "cs";
  return (
    <>
      {/* Named by its hidden text, not aria-label: the initials are visible
          text that the name could not contain (WCAG 2.5.3, axe). */}
      <button
        type="button"
        popoverTarget={id}
        className={`account-trigger account-trigger-${placement}`}
      >
        <span aria-hidden className="avatar">
          {initials(user.name, user.email)}
        </span>
        {labels.short ? <span aria-hidden>{labels.short}</span> : null}
        <span className="sr-only">{labels.account}</span>
      </button>
      <div id={id} popover="auto" className={`account-menu account-menu-${placement}`}>
        <div className="px-2.5 pt-2 pb-3">
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="truncate text-caption text-ink-muted">{user.email}</p>
        </div>
        <ul className="flex flex-col gap-0.5 border-t border-line pt-1">
          {allBuildings ? (
            <li>
              <Link href={`/${locale}/b?choose`} className="menuitem">
                <Building2 aria-hidden strokeWidth={1.75} />
                {labels.allBuildings}
              </Link>
            </li>
          ) : null}
          <li>
            <LocaleSwitch to={other} className="menuitem">
              <Languages aria-hidden strokeWidth={1.75} />
              {labels.language}
            </LocaleSwitch>
          </li>
          <li>
            <form action={signOut}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="menuitem w-full">
                <LogOut aria-hidden strokeWidth={1.75} />
                {labels.signOut}
              </button>
            </form>
          </li>
        </ul>
      </div>
    </>
  );
}
