import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { HeaderAccount } from "@/components/header-account";
import { pageMainClass, SiteChrome } from "@/components/site-chrome";
import { PersonaSwitcher } from "@/features/demo/components/demo-chrome";
import { personaRows } from "@/features/demo/rows";
import { SafeNext } from "@/features/shared/action";
import { pageLocale } from "@/i18n/locale";
import { demoHoursLeft, personaOf } from "@/lib/demo";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/demo/[buildingId]">): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Demo" });
  return { title: t("pageTitle") };
}

/**
 * The persona picker (04-screens § 2, US-17): after the demo start and from
 * the strip's "Přepnout osobu". Only a persona of this copy gets it; any
 * other member or visitor gets the not-found page, an expired copy the
 * "demo expired" page (memberOnPage).
 */
export default async function PersonaPickerPage({
  params,
  searchParams,
}: PageProps<"/[locale]/demo/[buildingId]">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/demo/${buildingId}`);
  if (!viewer.demo || personaOf(viewer.demo, viewer.userId) === null) notFound();
  const base = `/${locale}/b/${buildingId}`;
  const from = SafeNext.parse((await searchParams).from);
  const [t, rows] = await Promise.all([
    getTranslations({ locale, namespace: "Demo" }),
    personaRows(locale, viewer.demo, viewer.userId),
  ]);
  const hours = demoHoursLeft(viewer.demo.expiresAt, new Date());

  return (
    <SiteChrome locale={locale} actions={<HeaderAccount locale={locale} />}>
      <main id="content" className={`${pageMainClass} py-10 md:py-16`}>
        <div className="mx-auto flex max-w-md flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-caption text-ink-muted">{typeset(locale, t("strip", { hours }))}</p>
            <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
          </div>
          <PersonaSwitcher
            locale={locale}
            buildingId={buildingId}
            from={from ?? base}
            rows={rows}
            currentLabel={t("current")}
          />
          <p className="text-sm text-ink-muted">{typeset(locale, t("switchHint"))}</p>
        </div>
      </main>
    </SiteChrome>
  );
}
