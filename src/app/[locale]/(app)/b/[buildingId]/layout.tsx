import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AppFrame } from "@/components/app-frame";
import { pageLocale } from "@/i18n/locale";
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

  return (
    <AppFrame
      locale={locale}
      building={building}
      labels={{
        main: t("main"),
        skip: t("skip"),
        home: t("home"),
        settings: t("settings"),
        signOut: t("signOut"),
        otherBuildings: t("otherBuildings"),
        role: viewer.role === "board" ? t("roleBoard") : t("roleOwner"),
        summary: [building.city, t("unitCount", { count: building.unitCount })]
          .filter(Boolean)
          .join(" · "),
      }}
    >
      {children}
    </AppFrame>
  );
}
