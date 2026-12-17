import Link from "next/link";
import type { ReactNode } from "react";
import { LocaleSwitch } from "@/components/locale-switch";
import type { Locale } from "@/i18n/routing";
import { systemMessages } from "@/i18n/system-messages";
import { Wordmark } from "./wordmark";

const SOURCE_URL = "https://github.com/bohdan-herman/pamet-domu";

export const linkClass =
  "inline-flex min-h-(--tap-min) items-center text-accent-ink decoration-1 underline-offset-2 hover:underline";

/**
 * Header (wordmark, the header action) and footer (legal line, source, the
 * same page in the other language) shared by the landing, auth, system pages
 * and the buildings list (review M0, m-4). Server pages pass `HeaderAccount`
 * as `actions` (review M1, B-1); strings come from system.json so the client
 * error page can use it too.
 */
export function SiteChrome({
  locale,
  actions,
  children,
}: {
  locale: Locale;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = systemMessages[locale];
  const other: Locale = locale === "cs" ? "en" : "cs";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-content flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-4 md:px-6 lg:px-8">
        <Wordmark locale={locale} />
        {actions}
      </header>
      {children}
      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-content flex-wrap items-center gap-x-6 px-4 py-2 text-sm text-ink-muted md:px-6 lg:px-8">
          <p className="py-3">{t.footerLegal}</p>
          <Link className={linkClass} href={`/${locale}#privacy`}>
            {t.footerPrivacy}
          </Link>
          <a className={linkClass} href={SOURCE_URL}>
            {t.footerSource}
          </a>
          <LocaleSwitch to={other} className={linkClass}>
            {t.switchLanguage}
          </LocaleSwitch>
        </div>
      </footer>
    </div>
  );
}

/** The one container every chrome page puts its content in. */
export const pageMainClass = "mx-auto w-full max-w-content flex-1 px-4 md:px-6 lg:px-8";
