import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { AddDeadline } from "@/features/deadlines/components/add-deadline";
import { DeadlineList } from "@/features/deadlines/components/deadline-list";
import { deadlineListLabels } from "@/features/deadlines/labels";
import { deadlineRows } from "@/features/deadlines/rows";
import { pageLocale } from "@/i18n/locale";
import { daysUntil, pragueToday } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { isBoard } from "@/server/auth/guards";
import { memberOnPage } from "@/server/auth/pages";
import { listBoardPeople } from "@/server/dal/members";
import { listObligations } from "@/server/dal/registers";

type Props = PageProps<"/[locale]/b/[buildingId]/deadlines">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Deadlines" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * Deadlines (04-screens § 10, US-09): overdue, within 30 days, later, done
 * and hidden (both collapsed). The board marks them done, alone or in
 * bulk, postpones, dismisses or assigns them (row menu, C§25) and adds its
 * own; owners see the ones marked for owners (RLS).
 */
export default async function DeadlinesPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const viewer = await memberOnPage(locale, buildingId, `/${locale}/b/${buildingId}/deadlines`);
  const board = viewer.role === "board";
  const today = pragueToday();
  const [items, t, labels, people] = await Promise.all([
    listObligations(viewer, { withDismissed: board }),
    getTranslations({ locale, namespace: "Deadlines" }),
    deadlineListLabels(locale),
    isBoard(viewer) ? listBoardPeople(viewer) : Promise.resolve(undefined),
  ]);
  const rows = await deadlineRows(locale, buildingId, today, items);
  const open = rows.filter((r) => r.status === "open");
  const days = new Map(items.map((o) => [o.id, daysUntil(today, o.dueOn)]));
  const due = (min: number, max: number) =>
    open.filter((r) => {
      const d = days.get(r.id) ?? 0;
      return d >= min && d <= max;
    });
  const done = rows.filter((r) => r.status === "done");
  const hidden = rows.filter((r) => r.status === "dismissed");
  const sections = [
    { id: "overdue", title: t("overdue"), rows: due(-100_000, -1) },
    { id: "soon", title: t("soon"), rows: due(0, 30) },
    { id: "later", title: t("later"), rows: due(31, 100_000) },
    { id: "done", title: t("showDone", { count: done.length }), rows: done, collapsed: true },
    {
      id: "hidden",
      title: t("showDismissed", { count: hidden.length }),
      rows: hidden,
      collapsed: true,
    },
  ];

  return (
    <div className="flex max-w-reading flex-col gap-6">
      <Toaster />
      <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
      {board ? (
        <AddDeadline
          locale={locale}
          buildingId={buildingId}
          labels={{
            add: t("add"),
            title: t("addTitle"),
            date: t("addDate"),
            visibility: t("addVisibility"),
            board: t("addBoard"),
            owners: t("addOwners"),
            submit: t("addSubmit"),
          }}
        />
      ) : null}
      {rows.length === 0 ? (
        <p className="text-ink-muted">{typeset(locale, t("empty"))}</p>
      ) : (
        <>
          {open.length === 0 || due(-100_000, 30).length === 0 ? (
            <p className="text-ink-muted">{typeset(locale, t("allDone"))}</p>
          ) : null}
          <DeadlineList
            locale={locale}
            buildingId={buildingId}
            sections={sections}
            canEdit={board}
            people={people}
            bulk
            labels={labels}
          />
        </>
      )}
    </div>
  );
}
