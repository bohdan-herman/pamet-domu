import { getTranslations } from "next-intl/server";
import { Toaster } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { formatDate, pragueToday } from "@/lib/format";
import { typesetText } from "@/lib/typeset";
import type { BuildingMember } from "@/server/auth/guards";
import { listAnnouncementDrafts, listAnnouncements } from "@/server/dal/announcements";
import { countUnreadRequests } from "@/server/dal/requests";
import type { InboxLabels } from "../labels";
import { AnnouncementDialog, type AnnouncementFormLabels } from "./announcement-dialog";
import { AnnouncementDrafts, type AnnouncementDraftLabels } from "./announcement-drafts";
import { InboxShell } from "./inbox-shell";
import { NewRequestDialog } from "./new-request-dialog";

/**
 * The Oznámení tab: newest first, with "valid until"; the board's [Nové
 * oznámení] and, above the list, drafts its assistants left (M6.3).
 */
export async function AnnouncementsPage({
  locale,
  viewer,
  unitCount,
}: {
  locale: Locale;
  viewer: BuildingMember;
  unitCount: number;
}) {
  const board = viewer.role === "board";
  const [t, announcements, drafts, unread] = await Promise.all([
    getTranslations({ locale }),
    listAnnouncements(viewer),
    viewer.role === "board" ? listAnnouncementDrafts({ ...viewer, role: "board" }) : [],
    countUnreadRequests(viewer),
  ]);
  const formLabels = t.raw("Announcements.form") as AnnouncementFormLabels;
  const labels = t.raw("Inbox") as InboxLabels;
  const today = pragueToday();
  const date = (iso: string) => formatDate(locale, new Date(`${iso}T12:00:00Z`));

  return (
    <InboxShell
      locale={locale}
      buildingId={viewer.buildingId}
      tab="announcements"
      unread={unread}
      labels={labels}
      action={
        board ? (
          <AnnouncementDialog
            primary
            locale={locale}
            buildingId={viewer.buildingId}
            unitCount={unitCount}
            labels={formLabels}
          />
        ) : (
          <NewRequestDialog locale={locale} buildingId={viewer.buildingId} labels={labels} />
        )
      }
    >
      {drafts.length > 0 ? (
        <AnnouncementDrafts
          locale={locale}
          buildingId={viewer.buildingId}
          unitCount={unitCount}
          drafts={drafts.map((d) => ({ ...d, draftedOn: formatDate(locale, d.draftedAt) }))}
          labels={t.raw("Announcements.drafts") as AnnouncementDraftLabels}
          formLabels={formLabels}
        />
      ) : null}
      {announcements.length === 0 ? (
        <div className="flex max-w-md flex-col gap-2 py-6">
          <p className="text-title font-semibold">{t("Announcements.empty.title")}</p>
          <p className="text-sm text-ink-muted">
            {board ? t("Announcements.empty.boardBody") : t("Announcements.empty.ownerBody")}
          </p>
        </div>
      ) : (
        <ol className="flex max-w-reading flex-col divide-y divide-line">
          {announcements.map((a) => {
            const expired = a.validUntil !== null && a.validUntil < today;
            return (
              <li key={a.id} className={`py-4 ${expired ? "text-ink-muted" : ""}`}>
                <article aria-labelledby={`announcement-${a.id}`}>
                  <h2 id={`announcement-${a.id}`} className="text-lead font-semibold">
                    {typesetText(locale, a.title)}
                  </h2>
                  <p className="mt-1 text-caption text-ink-muted">
                    {[
                      t("Announcements.published", { date: formatDate(locale, a.publishedAt) }),
                      a.validUntil
                        ? t(expired ? "Announcements.expired" : "Announcements.validUntil", {
                            date: date(a.validUntil),
                          })
                        : null,
                      a.authorName ? t("Announcements.by", { name: a.authorName }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="mt-2 text-base whitespace-pre-wrap">{a.body}</p>
                </article>
              </li>
            );
          })}
        </ol>
      )}
      <Toaster />
    </InboxShell>
  );
}
