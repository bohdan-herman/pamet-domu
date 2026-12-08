import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AppFrame } from "@/components/app-frame";
import { pageLocale } from "@/i18n/locale";
import { systemMessages } from "@/i18n/system-messages";
import { typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { getBuildingSummary } from "@/server/dal/buildings";

export default async function BuildingLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const building = await getBuildingSummary(viewer);
  if (!building) notFound();
  const t = await getTranslations({ locale, namespace: "Nav" });
  const role = viewer.role === "board" ? t("roleBoard") : t("roleOwner");

  return (
    <AppFrame
      locale={locale}
      building={{ id: building.id, name: typesetText(locale, building.name) }}
      user={{ name: viewer.name, email: viewer.email }}
      buildingCount={building.viewerBuildingCount}
      labels={{
        main: t("main"),
        skip: t("skip"),
        home: t("home"),
        settings: t("settings"),
        signOut: t("signOut"),
        otherBuildings: t("otherBuildings"),
        role,
        summary: [building.city, t("unitCount", { count: building.unitCount }), role]
          .filter(Boolean)
          .join(" · "),
        account: {
          account: t("account", { name: viewer.name }),
          short: t("accountShort"),
          allBuildings: t("otherBuildings"),
          language: systemMessages[locale].switchLanguage,
          signOut: t("signOut"),
        },
      }}
    >
      {children}
    </AppFrame>
  );
}
