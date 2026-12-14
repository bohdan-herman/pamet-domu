import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { InboxPage } from "@/features/inbox/components/inbox-page";
import { InboxSearch } from "@/features/inbox/schemas";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

type Props = PageProps<"/[locale]/b/[buildingId]/inbox">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Inbox" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/** Požadavky (04-screens § 11, US-13): the list, and the thread beside it from 1024 px. */
export default async function InboxRoute({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}/inbox`);
  return (
    <InboxPage
      locale={locale}
      viewer={viewer}
      search={InboxSearch.parse(await searchParams)}
      requestId={null}
      unitCount={viewer.building.unitCount}
    />
  );
}
