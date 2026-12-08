import { Check } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { pageLocale } from "@/i18n/locale";
import type { Locale } from "@/i18n/routing";
import { typeset } from "@/lib/typeset";
import { isBoard, type BoardViewer, type MemberViewer } from "@/server/auth/guards";
import { memberOnPage } from "@/server/auth/pages";
import { getBuildingSummary } from "@/server/dal/buildings";
import { countInvites } from "@/server/dal/invites";
import { listUnits } from "@/server/dal/units";
import { ClearJoined } from "./clear-joined";

type Props = PageProps<"/[locale]/b/[buildingId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: await buildingPageTitle(locale, buildingId, t("home")) };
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
  const building = await getBuildingSummary(viewer);
  const joined = (await searchParams).joined === "1";

  return (
    <div className="flex max-w-reading flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h1 className="text-heading font-semibold text-balance md:text-page">
          {typeset(locale, building?.name ?? "")}
        </h1>
        {joined ? <Welcome locale={locale} viewer={viewer} /> : null}
      </div>
      {isBoard(viewer) ? (
        <BoardFirstRun locale={locale} viewer={viewer} unitCount={building?.unitCount ?? 0} />
      ) : (
        <OwnerFirstRun locale={locale} />
      )}
    </div>
  );
}

/** "Vítejte. Jste vlastníkem jednotky 12." under the H1, which names the building (M-2). */
async function Welcome({ locale, viewer }: { locale: Locale; viewer: MemberViewer }) {
  const t = await getTranslations({ locale, namespace: "Home" });
  const units =
    viewer.role === "owner" && viewer.unitIds.length > 0
      ? (await listUnits(viewer)).filter((u) => viewer.unitIds.includes(u.id)).map((u) => u.label)
      : [];
  const message =
    viewer.role === "board"
      ? t("joinedBoard")
      : units.length > 0
        ? t("joinedOwnerOfUnit", { unit: units.join(", ") })
        : t("joinedOwner");
  return (
    <p role="status" className="rounded-control bg-success-subtle px-3 py-2 text-success-ink">
      {typeset(locale, message)}
      <ClearJoined />
    </p>
  );
}

async function BoardFirstRun({
  locale,
  viewer,
  unitCount,
}: {
  locale: Locale;
  viewer: BoardViewer;
  unitCount: number;
}) {
  const [t, invites] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    countInvites(viewer),
  ]);
  const base = `/${locale}/b/${viewer.buildingId}/settings`;
  const steps = [
    {
      text: t("stepUnits"),
      done: unitCount > 0 ? t("unitsDone", { count: unitCount }) : null,
      href: `${base}/units`,
      action: t("stepUnitsAction"),
    },
    {
      text: t("stepInvites"),
      done:
        invites.total > 0 ? t("invitesDone", { count: invites.total, used: invites.used }) : null,
      href: `${base}/invites`,
      action: t("stepInvitesAction"),
    },
  ];
  const firstOpen = steps.findIndex((step) => step.done === null);

  return (
    <section aria-labelledby="first-run" className="flex flex-col gap-4">
      <h2 id="first-run" className="text-title font-semibold">
        {typeset(locale, t("boardEmptyTitle"))}
      </h2>
      <ol className="flex flex-col gap-5">
        {steps.map((step, index) => (
          <Step key={step.href} number={index + 1} done={step.done !== null}>
            <p>{typeset(locale, step.text)}</p>
            {step.done ? (
              <p className="text-sm text-ink-muted">
                <span className="sr-only">{t("stepDone")} </span>
                {step.done}
              </p>
            ) : null}
            <Link
              href={step.href}
              className={
                step.done
                  ? "btn btn-quiet btn-sm -ml-2.5"
                  : index === firstOpen
                    ? "btn btn-primary"
                    : "btn btn-secondary"
              }
            >
              {step.done ? t("stepEdit") : step.action}
            </Link>
          </Step>
        ))}
        <Step number={3} done={false}>
          <p className="text-ink-muted">{typeset(locale, t("stepDocuments"))}</p>
        </Step>
      </ol>
    </section>
  );
}

/** A numbered first-run step; a finished one shows a check instead of its number. */
function Step({ number, done, children }: { number: number; done: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold ${
          done ? "bg-success-subtle text-success-ink" : "bg-subtle text-ink-muted"
        }`}
      >
        {done ? <Check className="size-4" strokeWidth={2} /> : number}
      </span>
      <div className="flex flex-col items-start gap-2">{children}</div>
    </li>
  );
}

async function OwnerFirstRun({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-title font-semibold">{typeset(locale, t("ownerEmptyTitle"))}</h2>
      <p className="text-ink-muted">{typeset(locale, t("ownerEmptyBody"))}</p>
    </section>
  );
}
