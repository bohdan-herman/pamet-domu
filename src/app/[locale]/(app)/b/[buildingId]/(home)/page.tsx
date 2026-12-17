import { Check } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { DeadlineList } from "@/features/deadlines/components/deadline-list";
import { deadlineListLabels } from "@/features/deadlines/labels";
import { deadlineRows } from "@/features/deadlines/rows";
import { HomeAskBox } from "@/features/home/components/home-ask-box";
import { pageLocale } from "@/i18n/locale";
import type { Locale } from "@/i18n/routing";
import { formatDay, pragueToday } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { isBoard, type BoardViewer, type MemberViewer } from "@/server/auth/guards";
import { memberOnPage } from "@/server/auth/pages";
import { countInvites } from "@/server/dal/invites";
import { loadHomeSummary, type HomeSummary } from "@/server/dal/registers";
import { listUnits } from "@/server/dal/units";
import { ClearJoined } from "./clear-joined";
import {
  HomeAnnouncements,
  HomeRequests,
  HomeSpend,
  NextDeadline,
} from "@/features/home/components/home-sections";

type Props = PageProps<"/[locale]/b/[buildingId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: await buildingPageTitle(locale, buildingId, t("home")) };
}

/**
 * Building home (04-screens § 3, M5.6): "what needs me now?". Owners: the
 * next deadline, the ask box, their deadlines, their requests, current
 * announcements, the latest decisions. The board: the ask box, 30 days of
 * deadlines, what waits for review, unread requests, the latest
 * decisions, announcements and this month's AI spend. Without documents,
 * the first-run steps.
 */
export default async function BuildingHome({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}`);
  const { building } = viewer;
  const joined = (await searchParams).joined === "1";
  const today = pragueToday();
  const summary = await loadHomeSummary(viewer, today);
  // The board's home is two columns from 1280 px (04-screens § 3; m-11).
  const wide = summary.hasDocuments && isBoard(viewer);
  const dateLine = new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${today}T12:00:00Z`));

  return (
    <div
      {...(wide ? { "data-wide": true } : {})}
      className={`flex max-w-reading flex-col gap-8 ${wide ? "xl:max-w-none" : ""}`}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-heading font-semibold text-balance md:text-page">
            {typeset(locale, building.name)}
          </h1>
          <p className="text-sm text-ink-muted first-letter:uppercase">{dateLine}</p>
        </div>
        {joined ? <Welcome locale={locale} viewer={viewer} /> : null}
      </div>
      {summary.hasDocuments ? (
        <HomeSections locale={locale} viewer={viewer} summary={summary} today={today} />
      ) : isBoard(viewer) ? (
        <BoardFirstRun locale={locale} viewer={viewer} unitCount={building.unitCount} />
      ) : (
        <OwnerFirstRun locale={locale} buildingId={buildingId} />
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
          <p>{typeset(locale, t("stepDocumentsNow"))}</p>
          <Link
            href={`/${locale}/b/${viewer.buildingId}/documents`}
            className={firstOpen === -1 ? "btn btn-primary" : "btn btn-secondary"}
          >
            {t("stepDocumentsAction")}
          </Link>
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

async function OwnerFirstRun({ locale, buildingId }: { locale: Locale; buildingId: string }) {
  const t = await getTranslations({ locale, namespace: "Home" });
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-title font-semibold">{typeset(locale, t("ownerEmptyTitle"))}</h2>
      <p className="text-ink-muted">{typeset(locale, t("ownerEmptyBody"))}</p>
      <Link href={`/${locale}/b/${buildingId}/inbox`} className="btn btn-secondary mt-2 self-start">
        {t("writeBoard")}
      </Link>
    </section>
  );
}

async function HomeSections({
  locale,
  viewer,
  summary,
  today,
}: {
  locale: Locale;
  viewer: MemberViewer;
  summary: HomeSummary;
  today: string;
}) {
  const base = `/${locale}/b/${viewer.buildingId}`;
  const board = viewer.role === "board";
  const [t, a, r, d, labels, rows] = await Promise.all([
    getTranslations({ locale, namespace: "Home" }),
    getTranslations({ locale, namespace: "Ask.ui" }),
    getTranslations({ locale, namespace: "Registers" }),
    getTranslations({ locale, namespace: "Deadlines" }),
    deadlineListLabels(locale),
    deadlineRows(locale, viewer.buildingId, today, summary.deadlines),
  ]);

  const askBox = (
    <HomeAskBox
      askHref={`${base}/ask`}
      buildingId={viewer.buildingId}
      labels={{
        label: a("composer.label"),
        placeholder: a("composer.placeholder"),
        send: a("composer.send"),
        examples: t("askExamples"),
      }}
      examples={[a("empty.example1"), a("empty.example2"), a("empty.example3")]}
    />
  );
  const deadlines = (
    <section aria-labelledby="home-deadlines" className="flex flex-col gap-2">
      <h2 id="home-deadlines" className="text-title font-semibold">
        {board ? t("deadlinesTitle") : t("ownerDeadlinesTitle")}
      </h2>
      {rows.length === 0 ? (
        <p className="text-ink-muted">{typeset(locale, t("noDeadlines"))}</p>
      ) : (
        <DeadlineList
          locale={locale}
          buildingId={viewer.buildingId}
          sections={[{ id: "home", title: null, rows }]}
          canEdit={board}
          labels={labels}
        />
      )}
      <Link
        href={`${base}/deadlines`}
        className="self-start text-sm text-accent-ink underline-offset-2 hover:underline"
      >
        {summary.moreDeadlines > 0
          ? typeset(locale, d("more", { count: summary.moreDeadlines }))
          : d("all")}
      </Link>
    </section>
  );

  const review = board ? (
    <section aria-labelledby="home-review" className="flex flex-col items-start gap-2">
      <h2 id="home-review" className="text-title font-semibold">
        {t("toReviewTitle")}
      </h2>
      <p className="text-ink-muted">{t("toReview", { count: summary.toReview })}</p>
      {summary.toReview > 0 ? (
        <Link href={`${base}/review`} className="btn btn-secondary btn-sm">
          {t("openReview")}
        </Link>
      ) : null}
    </section>
  ) : null;
  const decisions = (
    <section aria-labelledby="home-decisions" className="flex flex-col gap-2">
      <h2 id="home-decisions" className="text-title font-semibold">
        {t("latestTitle")}
      </h2>
      {summary.latestResolutions.length === 0 ? (
        <p className="text-ink-muted">{t("noDecisions")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {summary.latestResolutions.map((res) => (
            <li key={res.id} className="flex flex-col gap-0.5">
              <p className="text-sm font-medium">
                {r("colNumber")} {res.number} · {typeset(locale, res.title)}
              </p>
              <blockquote className="quote line-clamp-2 text-sm">„{res.text}“</blockquote>
              {res.meetingDate || res.sourcePage ? (
                <p className="text-caption text-ink-muted">
                  {res.meetingDate
                    ? r("meeting", { date: formatDay(locale, res.meetingDate) })
                    : null}
                  {res.meetingDate && res.sourcePage ? " · " : null}
                  {res.sourcePage ? (
                    <Link
                      className="text-accent-ink underline decoration-1 underline-offset-2"
                      href={`${base}/documents/${res.documentId}?page=${res.sourcePage}${
                        res.charStart !== null && res.charEnd !== null
                          ? `&hl=${res.charStart}-${res.charEnd}`
                          : ""
                      }`}
                    >
                      {r("page", { page: res.sourcePage })}
                    </Link>
                  ) : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Link
        href={`${base}/registers/resolutions`}
        className="self-start text-sm text-accent-ink underline-offset-2 hover:underline"
      >
        {t("allResolutions")}
      </Link>
    </section>
  );

  if (isBoard(viewer)) {
    // ≥ 1280: what to act on (ask, deadlines, decisions) | what waits
    // (review, requests, announcements, spend). Below: one column in which
    // review and requests come before decisions (04§3; design re-check N-8).
    return (
      <>
        <Toaster />
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] xl:items-start xl:gap-x-12">
          <div className="flex min-w-0 flex-col gap-8 xl:col-start-1 xl:row-start-1">
            {askBox}
            {deadlines}
          </div>
          <div className="flex min-w-0 flex-col gap-8 xl:col-start-2 xl:row-span-2 xl:row-start-1">
            {review}
            <HomeRequests locale={locale} viewer={viewer} />
            <HomeAnnouncements locale={locale} viewer={viewer} today={today} />
            <HomeSpend locale={locale} viewer={viewer} />
          </div>
          <div className="flex min-w-0 flex-col gap-8 xl:col-start-1 xl:row-start-2">
            {decisions}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Toaster />
      {rows[0] ? <NextDeadline row={rows[0]} /> : null}
      {askBox}
      {deadlines}
      <HomeRequests locale={locale} viewer={viewer} />
      <HomeAnnouncements locale={locale} viewer={viewer} today={today} />
      {decisions}
    </>
  );
}
