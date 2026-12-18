import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { pageLocale } from "@/i18n/locale";
import { typeset } from "@/lib/typeset";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/demo/expired">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Demo" });
  return { title: t("expiredPageTitle") };
}

/**
 * "Demo expired" (04-screens § 17): where a persona of a copy past its 24
 * hours lands. The new demo starts from the landing's button (Turnstile).
 */
export default async function DemoExpiredPage({ params }: PageProps<"/[locale]/demo/expired">) {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Demo" });
  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main id="content" className={`${pageMainClass} py-16 md:py-24`}>
        <h1 className="text-heading font-semibold md:text-page">{t("expiredTitle")}</h1>
        <p className="mt-2 max-w-reading text-ink-muted">{typeset(locale, t("expiredBody"))}</p>
        <p className="mt-6">
          <a className="btn btn-primary" href={`/${locale}#demo`}>
            {t("expiredAction")}
          </a>
        </p>
      </main>
    </SiteChrome>
  );
}
