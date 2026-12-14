import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { pageLocale } from "@/i18n/locale";
import { formatDate } from "@/lib/format";
import { typeset } from "@/lib/typeset";
import { boardOnPage } from "@/server/auth/pages";
import { listReviewQueue } from "@/server/dal/review";

type Props = PageProps<"/[locale]/b/[buildingId]/review">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Review" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

/**
 * The review queue (04-screens § 8, board only; owners get not-found):
 * documents whose extracted fields wait for the board, oldest first.
 */
export default async function ReviewQueuePage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId } = await params;
  const base = `/${locale}/b/${buildingId}`;
  const board = await boardOnPage(locale, buildingId, `${base}/review`);
  const [queue, t, d] = await Promise.all([
    listReviewQueue(board),
    getTranslations({ locale, namespace: "Review" }),
    getTranslations({ locale, namespace: "Documents" }),
  ]);

  return (
    <div className="flex max-w-reading flex-col gap-6">
      <h1 className="text-heading font-semibold md:text-page">{t("title")}</h1>
      {queue.length === 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{typeset(locale, t("queueEmpty"))}</p>
          <p className="text-ink-muted">{typeset(locale, t("queueEmptyBody"))}</p>
        </div>
      ) : (
        <ul aria-label={t("queue")} className="flex flex-col">
          {queue.map((item) => (
            <li key={item.documentId} className="border-b border-line">
              <Link
                href={`${base}/review/${item.documentId}`}
                className="flex items-center gap-3 py-3 hover:bg-subtle"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-balance">{typeset(locale, item.title)}</span>
                  <span className="text-caption text-ink-muted">
                    {[
                      d(`type_${item.docType}`),
                      formatDate(locale, new Date(item.createdAt)),
                      item.pending > 0 ? t("pending", { count: item.pending }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {item.unverified > 0 ? (
                  <span className="badge badge-danger">
                    {t("unverifiedCount", { count: item.unverified })}
                  </span>
                ) : null}
                <ChevronRight aria-hidden className="size-4 text-ink-muted" strokeWidth={1.75} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
