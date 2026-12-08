import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { linkClass, pageMainClass, SiteChrome } from "@/components/site-chrome";
import { routing, type Locale } from "@/i18n/routing";
import { typeset, typesetText } from "@/lib/typeset";

const currentLocale = async (): Promise<Locale> => {
  const locale = await getLocale();
  return (routing.locales as readonly string[]).includes(locale) ? (locale as Locale) : "cs";
};

// One page for "missing" and "not allowed": no existence leak (04-screens § 17).
export default async function NotFound() {
  const locale = await currentLocale();
  const t = await getTranslations({ locale, namespace: "System" });

  return (
    <SiteChrome locale={locale}>
      {/* not-found cannot export metadata; React hoists this into <head>. */}
      <title>{typesetText(locale, `${t("notFoundPageTitle")} – Paměť domu`)}</title>
      <main className={`${pageMainClass} py-16 md:py-24`}>
        <h1 className="text-heading font-semibold md:text-page">{t("notFoundTitle")}</h1>
        <p className="mt-2 max-w-reading text-ink-muted">{typeset(locale, t("notFoundBody"))}</p>
        <p className="mt-6">
          <Link className={linkClass} href={`/${locale}`}>
            {t("notFoundAction")}
          </Link>
        </p>
      </main>
    </SiteChrome>
  );
}
