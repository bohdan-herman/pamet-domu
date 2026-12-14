import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Toaster } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import type { BuildingMember } from "@/server/auth/guards";
import { countRequests, getRequestThread, listRequests } from "@/server/dal/requests";
import { filtersOf, inboxQuery } from "../filters";
import type { InboxLabels } from "../labels";
import type { InboxSearch } from "../schemas";
import { AnnouncementDialog, type AnnouncementFormLabels } from "./announcement-dialog";
import { InboxKeys } from "./inbox-keys";
import { InboxShell } from "./inbox-shell";
import { NewRequestDialog } from "./new-request-dialog";
import { RequestsPane } from "./requests-pane";
import { ThreadPane } from "./thread-pane";

/**
 * The Požadavky tab (04-screens § 11) for `/inbox` and `/inbox/:id`: the
 * list column and the thread side by side from 1024 px; below it the list
 * or the thread. Someone else's request (or one in another building) is
 * the not-found page: RLS returns nothing.
 */
export async function InboxPage({
  locale,
  viewer,
  search,
  requestId,
  unitCount,
}: {
  locale: Locale;
  viewer: BuildingMember;
  search: InboxSearch;
  requestId: string | null;
  unitCount: number;
}) {
  const board = viewer.role === "board";
  const filters = filtersOf(viewer.role, search);
  const [t, counts, page, thread] = await Promise.all([
    getTranslations({ locale }),
    countRequests(viewer),
    listRequests(viewer, filters),
    requestId ? getRequestThread(viewer, requestId) : Promise.resolve(null),
  ]);
  if (requestId && !thread) notFound();
  const labels = t.raw("Inbox") as InboxLabels;
  const listHref = `/${locale}/b/${viewer.buildingId}/inbox${inboxQuery(search)}`;
  const announcementLabels = t.raw("Announcements.form") as AnnouncementFormLabels;

  return (
    <InboxShell
      locale={locale}
      buildingId={viewer.buildingId}
      tab="requests"
      unread={counts.unread}
      labels={labels}
      action={
        board ? (
          <AnnouncementDialog
            locale={locale}
            buildingId={viewer.buildingId}
            unitCount={unitCount}
            labels={announcementLabels}
          />
        ) : (
          <NewRequestDialog locale={locale} buildingId={viewer.buildingId} labels={labels} />
        )
      }
    >
      <InboxKeys listHref={listHref} currentId={thread?.id ?? null} />
      <div className="lg:grid lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:gap-8">
        <div className={thread ? "max-lg:hidden" : undefined}>
          <RequestsPane
            locale={locale}
            buildingId={viewer.buildingId}
            board={board}
            search={search}
            counts={counts}
            page={page}
            currentId={thread?.id ?? null}
            labels={labels}
          />
        </div>
        <div className={thread ? "lg:border-l lg:border-line lg:pl-8" : "max-lg:hidden"}>
          {thread ? (
            <ThreadPane
              locale={locale}
              buildingId={viewer.buildingId}
              board={board}
              thread={thread}
              listHref={listHref}
              labels={labels}
            />
          ) : page.items.length > 0 ? (
            <p className="pt-12 text-sm text-ink-muted">{labels.empty.pick}</p>
          ) : null}
        </div>
      </div>
      <Toaster />
    </InboxShell>
  );
}
