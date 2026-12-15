import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { ConnectionsPage } from "@/features/mcp/components/connections-page";
import { pageLocale } from "@/i18n/locale";
import { memberOnPage } from "@/server/auth/pages";
import { getEnv } from "@/server/platform/env";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/connections">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Connections" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/** Settings → Connected assistants (04-screens § 15, US-16): every member, own grants only. */
export default async function ConnectionsSettingsPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/connections`,
  );
  const env = getEnv();
  return (
    <ConnectionsPage
      locale={locale}
      user={viewer}
      mcpUrl={env.MCP_OAUTH === "on" ? (env.MCP_RESOURCE_URL ?? null) : null}
    />
  );
}
