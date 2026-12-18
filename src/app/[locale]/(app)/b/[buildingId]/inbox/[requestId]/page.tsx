import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { InboxPage } from "@/features/inbox/components/inbox-page";
import { InboxSearch } from "@/features/inbox/schemas";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";

type Props = PageProps<"/[locale]/b/[buildingId]/inbox/[requestId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Inbox" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * One request (04-screens §§ 11–12). The id is a UUID or the not-found
 * page; a request the viewer may not see is not found as well (RLS).
 */
export default async function RequestRoute({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId, requestId } = await params;
  if (!z.uuid().safeParse(requestId).success) notFound();
  const viewer = await memberOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/inbox/${requestId}`,
  );
  return (
    <InboxPage
      locale={locale}
      viewer={viewer}
      search={InboxSearch.parse(await searchParams)}
      requestId={requestId}
      unitCount={viewer.building.unitCount}
    />
  );
}
