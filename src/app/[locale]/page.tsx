import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { routing, type Locale } from "@/i18n/routing";

const SOURCE_URL = "https://github.com/bohdan-herman/pamet-domu";

export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "Landing" });
  const f = await getTranslations({ locale, namespace: "Footer" });
  const other: Locale = locale === "cs" ? "en" : "cs";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-content px-4 pt-6 md:px-8">
        <p className="text-sm font-semibold">Paměť domu</p>
      </header>

      <main className="mx-auto w-full max-w-content flex-1 px-4 py-16 md:px-8 md:py-24">
        <h1 className="max-w-reading text-(length:--text-fluid-hero) leading-tight font-semibold tracking-tight text-balance">
          {t("title")}
        </h1>
        <p className="mt-6 max-w-reading text-(length:--text-fluid-lede) text-ink-muted">
          {t("lede")}
        </p>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-content flex-wrap items-center gap-x-6 px-4 py-2 text-sm text-ink-muted md:px-8">
          <p className="py-3">{f("legal")}</p>
          <a
            className="inline-flex min-h-(--tap-min) items-center text-accent-ink"
            href={SOURCE_URL}
          >
            {f("source")}
          </a>
          <Link
            className="inline-flex min-h-(--tap-min) items-center text-accent-ink"
            href={`/${other}`}
            hrefLang={other}
            lang={other}
          >
            {f("switchLanguage")}
          </Link>
        </div>
      </footer>
    </div>
  );
}
