import { getTranslations } from "next-intl/server";
import { AppFrame } from "@/components/app-frame";
import { pageLocale } from "@/i18n/locale";
import { systemMessages } from "@/i18n/system-messages";
import { typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { countUnreadRequests } from "@/server/dal/requests";

export default async function BuildingLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const { building } = viewer;
  const [t, unreadRequests] = await Promise.all([
    getTranslations({ locale, namespace: "Nav" }),
    countUnreadRequests(viewer),
  ]);
  const role = viewer.role === "board" ? t("roleBoard") : t("roleOwner");

  return (
    <AppFrame
      locale={locale}
      building={{ id: building.id, name: typesetText(locale, building.name) }}
      user={{ name: viewer.name, email: viewer.email }}
      buildingCount={building.viewerBuildingCount}
      isBoard={viewer.role === "board"}
      unreadRequests={unreadRequests}
      labels={{
        main: t("main"),
        skip: t("skip"),
        home: t("home"),
        ask: t("ask"),
        documents: t("documents"),
        review: t("review"),
        inbox: t("inbox"),
        unread: t("unread"),
        deadlines: t("deadlines"),
        registers: t("registers"),
        resolutions: t("resolutions"),
        contracts: t("contracts"),
        inspections: t("inspections"),
        more: t("more"),
        boardOnly: t("boardOnly"),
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
