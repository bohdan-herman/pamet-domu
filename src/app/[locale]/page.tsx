import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { routing } from "@/i18n/routing";
import { typeset } from "@/lib/typeset";

export async function generateMetadata({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return { title: { absolute: t("landingTitle") } };
}

export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: "Landing" });

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main className={`${pageMainClass} py-16 md:py-24`}>
        <h1 className="max-w-reading text-hero font-semibold text-balance">
          {typeset(locale, t("title"))}
        </h1>
        <p className="mt-6 max-w-reading text-intro text-ink-muted">{typeset(locale, t("lede"))}</p>
      </main>
    </SiteChrome>
  );
}
