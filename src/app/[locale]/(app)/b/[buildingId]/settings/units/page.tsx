import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AddUnitsForm } from "@/features/units/components/add-units-form";
import { pageLocale } from "@/i18n/locale";
import { formatShare } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { listUnits } from "@/server/dal/units";

type Props = PageProps<"/[locale]/b/[buildingId]/settings/units">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: await pageLocale(params), namespace: "Units" });
  return { title: t("title") };
}

/** Units (04-screens § 14): members read labels and shares; the board adds and sees owners. */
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

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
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
                    {board ? (
                      <span className="block text-caption text-ink-muted md:hidden">
                        {unit.owners.join(", ") || t("noOwner")}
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
                    <td className="hidden text-ink-muted md:table-cell">
                      {unit.owners.join(", ") || t("noOwner")}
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
