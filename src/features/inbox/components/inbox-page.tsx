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
 * The Požadavky tab (04-screens § 11) for `/inbox` and `/inbox/:id`: from
 * 1280 px the list (26 rem, its own scroll) and the thread side by side in
 * the wide container, the thread's text at reading width (design review
 * M8, verdict (a)); below it the list or the thread. Someone else's request (or one in another building) is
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
      threadOpen={thread !== null}
      action={
        board ? (
          <AnnouncementDialog
            locale={locale}
            buildingId={viewer.buildingId}
            unitCount={unitCount}
            labels={announcementLabels}
          />
        ) : counts.open + counts.answered + counts.closed === 0 ? null : (
          // The owner's empty state carries the one "Nový požadavek" (M8, m-2).
          <NewRequestDialog locale={locale} buildingId={viewer.buildingId} labels={labels} />
        )
      }
    >
      <InboxKeys listHref={listHref} currentId={thread?.id ?? null} />
      <div className="xl:flex xl:items-start xl:gap-8">
        <div
          className={`xl:sticky xl:top-0 xl:max-h-dvh xl:w-[26rem] xl:shrink-0 xl:overflow-y-auto xl:pb-4 ${thread ? "max-xl:hidden" : ""}`}
        >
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
        <div
          className={`min-w-0 xl:flex-1 ${thread ? "xl:border-l xl:border-line xl:pl-8" : "max-xl:hidden"}`}
        >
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
            // Centred in the pane below the page header (design re-check p-4).
            <p className="flex min-h-80 flex-col items-center justify-center gap-1 text-center text-sm text-ink-muted xl:min-h-[calc(100dvh-16rem)]">
              {labels.empty.pick}
              <span className="text-caption">{labels.keys.hint}</span>
            </p>
          ) : null}
        </div>
      </div>
      <Toaster />
    </InboxShell>
  );
}
