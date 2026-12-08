"use client";

import { useParams } from "next/navigation";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import type { Locale } from "@/i18n/routing";
import { systemMessages } from "@/i18n/system-messages";
import { typeset, typesetText } from "@/lib/typeset";

// Server error page (04-screens § 17). The digest is the support code: it is
// logged on the server next to the error, and it reveals nothing itself.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams<{ locale: string }>();
  const locale: Locale = params.locale === "en" ? "en" : "cs";
  const t = systemMessages[locale];

  return (
    <SiteChrome locale={locale}>
      <title>{typesetText(locale, `${t.errorPageTitle} – Paměť domu`)}</title>
      <main className={`${pageMainClass} py-16 md:py-24`}>
        <h1 className="text-heading font-semibold md:text-page">{typeset(locale, t.errorTitle)}</h1>
        <p className="mt-2 text-ink-muted">{t.errorBody}</p>
        {error.digest ? (
          <p className="mt-2 text-sm text-ink-muted">
            {t.errorCodeLabel} <code className="font-mono">{error.digest}</code>
          </p>
        ) : null}
        <p className="mt-6">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-(--tap-min) items-center rounded-control bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover"
          >
            {t.errorAction}
          </button>
        </p>
      </main>
    </SiteChrome>
  );
}
