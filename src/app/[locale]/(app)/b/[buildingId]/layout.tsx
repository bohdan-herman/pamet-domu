import { getTranslations } from "next-intl/server";
import { AppFrame } from "@/components/app-frame";
import { DemoStrip, PersonaSwitcher } from "@/features/demo/components/demo-chrome-on-demand";
import { personaRows } from "@/features/demo/rows";
import { pageLocale } from "@/i18n/locale";
import { systemMessages } from "@/i18n/system-messages";
import { demoHoursLeft } from "@/lib/demo";
import { pragueToday } from "@/lib/format";
import { typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { loadNavMarks } from "@/server/dal/registers";
import { countUnreadRequests } from "@/server/dal/requests";

export default async function BuildingLayout({
  children,
  params,
}: LayoutProps<"/[locale]/b/[buildingId]">) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const { building } = viewer;
  const [t, td, unreadRequests, marks, rows] = await Promise.all([
    getTranslations({ locale, namespace: "Nav" }),
    getTranslations({ locale, namespace: "Demo" }),
    countUnreadRequests(viewer),
    loadNavMarks(viewer, pragueToday()),
    viewer.demo ? personaRows(locale, viewer.demo, viewer.userId) : null,
  ]);
  const role = viewer.role === "board" ? t("roleBoard") : t("roleOwner");
  // The copy's hours are counted when the page renders (the strip is static).
  const hours = viewer.demo ? demoHoursLeft(viewer.demo.expiresAt, new Date()) : 0;
  const demo =
    viewer.demo && rows
      ? {
          strip: (
            <DemoStrip
              locale={locale}
              buildingId={building.id}
              text={typesetText(locale, td("strip", { hours }))}
              switchLabel={td("switch")}
            />
          ),
          box: (
            <section aria-label={td("box")} className="flex flex-col gap-1.5 px-1">
              <p className="px-1.5 text-caption font-medium text-ink-muted">
                {typesetText(locale, td("stripShort", { hours }))}
              </p>
              <PersonaSwitcher
                locale={locale}
                buildingId={building.id}
                rows={rows}
                currentLabel={td("current")}
                compact
              />
            </section>
          ),
        }
      : undefined;

  return (
    <AppFrame
      locale={locale}
      building={{ id: building.id, name: typesetText(locale, building.name) }}
      user={{ name: viewer.name, email: viewer.email }}
      buildingCount={building.viewerBuildingCount}
      isBoard={viewer.role === "board"}
      unreadRequests={unreadRequests}
      marks={marks}
      demo={demo}
      labels={{
        main: t("main"),
        skip: t("skip"),
        home: t("home"),
        ask: t("ask"),
        documents: t("documents"),
        review: t("review"),
        reviewShort: t("reviewShort"),
        reviewCount: t.raw("reviewCount") as string, // a template: AppFrame fills {count}
        overdue: t("overdue"),
        inbox: t("inbox"),
        unread: t.raw("unread") as string, // a template: AppFrame fills {count}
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
