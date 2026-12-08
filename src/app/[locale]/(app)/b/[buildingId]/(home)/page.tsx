import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { pageLocale } from "@/i18n/locale";
import { typeset, typesetText } from "@/lib/typeset";
import { memberOnPage } from "@/server/auth/pages";
import { getBuildingSummary } from "@/server/dal/buildings";
import { listUnits } from "@/server/dal/units";

type Props = PageProps<"/[locale]/b/[buildingId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const building = await getBuildingSummary(viewer);
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: typesetText(locale, `${t("home")} – ${building?.name ?? ""}`) };
}

/**
 * Building home (04-screens § 3). In M1 a building has no documents yet, so
 * both roles see the first-run state; deadlines, the ask box and decisions
 * arrive with M2–M4.
 */
export default async function BuildingHome({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const [building, units] = await Promise.all([getBuildingSummary(viewer), listUnits(viewer)]);
  const t = await getTranslations({ locale, namespace: "Home" });
  const joined = (await searchParams).joined === "1";
  const myUnits = units.filter((u) => viewer.unitIds.includes(u.id)).map((u) => u.label);
  const base = `/${locale}/b/${buildingId}`;

  const joinedRole =
    viewer.role === "board"
      ? t("joinedBoard")
      : myUnits.length > 0
        ? t("joinedOwnerOfUnit", { unit: myUnits.join(", ") })
        : t("joinedOwner");

  return (
    <div className="flex max-w-reading flex-col gap-8">
      <h1 className="text-heading font-semibold text-balance md:text-page">{building?.name}</h1>
      {joined ? (
        <p role="status" className="rounded-control bg-success-subtle px-3 py-2 text-success-ink">
          {typeset(locale, t("joined", { building: building?.name ?? "", role: joinedRole }))}
        </p>
      ) : null}

      {viewer.role === "board" ? (
        <section aria-labelledby="first-run" className="flex flex-col gap-4">
          <h2 id="first-run" className="text-title font-semibold">
            {typeset(locale, t("boardEmptyTitle"))}
          </h2>
          <ol className="flex flex-col gap-4">
            <li className="flex flex-col items-start gap-2">
              <p>
                <span className="font-semibold">1. </span>
                {typeset(locale, t("stepUnits"))}
              </p>
              <Link
                href={`${base}/settings/units`}
                className={units.length === 0 ? "btn btn-primary" : "btn btn-secondary"}
              >
                {t("stepUnitsAction")}
              </Link>
            </li>
            <li className="flex flex-col items-start gap-2">
              <p>
                <span className="font-semibold">2. </span>
                {typeset(locale, t("stepInvites"))}
              </p>
              <Link
                href={`${base}/settings/invites`}
                className={units.length === 0 ? "btn btn-secondary" : "btn btn-primary"}
              >
                {t("stepInvitesAction")}
              </Link>
            </li>
            <li>
              <p className="text-ink-muted">
                <span className="font-semibold">3. </span>
                {typeset(locale, t("stepDocuments"))}
              </p>
            </li>
          </ol>
        </section>
      ) : (
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{typeset(locale, t("ownerEmptyTitle"))}</h2>
          <p className="text-ink-muted">{typeset(locale, t("ownerEmptyBody"))}</p>
        </section>
      )}
    </div>
  );
}
