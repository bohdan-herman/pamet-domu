import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { AddUnitsForm } from "@/features/units/components/add-units-form";
import { pageLocale } from "@/i18n/locale";
import { formatShare } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { listUnits, type UnitRow } from "@/server/dal/units";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/units">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Units" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/** The sum of the shares, when every unit uses the same denominator. */
function shareTotal(units: UnitRow[]): string | null {
  const denominator = units[0]?.shareDenominator;
  if (denominator === undefined || units.some((u) => u.shareDenominator !== denominator)) {
    return null;
  }
  return formatShare(
    units.reduce((sum, u) => sum + u.shareNumerator, 0),
    denominator,
  );
}

/**
 * Units (04-screens § 14): members read labels and shares; the board adds
 * and sees owners, with a summary line and the add form one jump away
 * (design review M1, m-5).
 */
export default async function UnitsPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(
    locale,
    buildingId,
    `/${locale}/b/${buildingId}/settings/units`,
  );
  const units = await listUnits(viewer);
  const t = await getTranslations({ locale, namespace: "Units" });
  const board = viewer.role === "board";
  const total = shareTotal(units);
  const summary = [
    t("summaryCount", { count: units.length }),
    board ? t("summaryOwned", { owned: units.filter((u) => u.owners.length > 0).length }) : null,
    total ? t("summaryShares", { shares: total }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={`flex flex-col gap-6 ${board ? "" : "max-w-reading"}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-1">
          <h2 className={board ? "sr-only" : "text-title font-semibold"}>{t("title")}</h2>
          {units.length > 0 ? <p className="text-sm text-ink-muted">{summary}</p> : null}
        </div>
        {board && units.length > 0 ? (
          <Link href="#add-units" className="btn btn-secondary">
            {t("bulkTitle")}
          </Link>
        ) : null}
      </div>
      {units.length === 0 ? (
        <div className="flex max-w-reading flex-col gap-1">
          <p className="text-title font-semibold">{t("emptyTitle")}</p>
          <p className="text-ink-muted">
            {typeset(locale, board ? t("emptyBody") : t("emptyOwner"))}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t("label")}</th>
                <th scope="col" className="num hidden md:table-cell">
                  {t("floor")}
                </th>
                <th scope="col" className="num">
                  {t("share")}
                </th>
                {board ? (
                  <th scope="col" className="hidden md:table-cell">
                    {t("owners")}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <tr key={unit.id}>
                  <td>
                    <span className="font-medium">{unit.label}</span>
                    {board && unit.owners.length > 0 ? (
                      <span className="block text-caption text-ink-muted md:hidden">
                        {typeset(locale, unit.owners.join(", "))}
                      </span>
                    ) : null}
                  </td>
                  <td className="num hidden md:table-cell">{unit.floor ?? ""}</td>
                  <td className="num">
                    <data value={`${unit.shareNumerator}/${unit.shareDenominator}`}>
                      {formatShare(unit.shareNumerator, unit.shareDenominator)}
                    </data>
                  </td>
                  {board ? (
                    <td className="hidden md:table-cell">
                      {unit.owners.length > 0 ? (
                        typeset(locale, unit.owners.join(", "))
                      ) : (
                        <span className="text-ink-faint">–</span>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {board ? (
        <div className="max-w-reading">
          <AddUnitsForm
            locale={locale}
            buildingId={buildingId}
            primary={units.length === 0}
            labels={{
              title: t("bulkTitle"),
              label: t("bulkLabel"),
              hint: t("bulkHint"),
              submit: t("submit"),
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
