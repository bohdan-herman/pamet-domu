import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { AnnouncementsPage } from "@/features/inbox/components/announcements-page";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

type Props = PageProps<"/[locale]/b/[buildingId]/inbox/announcements">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Announcements" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/** Oznámení (04-screens § 11, US-15): every member reads them; the board publishes. */
export default async function AnnouncementsRoute({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/inbox/announcements`,
  );
  return (
    <AnnouncementsPage locale={locale} viewer={viewer} unitCount={viewer.building.unitCount} />
  );
}
