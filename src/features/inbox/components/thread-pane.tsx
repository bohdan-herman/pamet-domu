import { ArrowLeft, MessageCircleQuestion } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { Locale } from "@/i18n/routing";
import { formatDateTime, formatWhen } from "@/lib/format";
import { initials } from "@/lib/initials";
import { typesetText } from "@/lib/typeset";
import type { ThreadView } from "@/server/dal/requests";
import type { InboxLabels } from "../labels";
import { ClampedText } from "./clamped-text";
import { MarkRead } from "./mark-read";
import { MessageBody, MessageSources, type MessageBodyLabels } from "./message-body";
import { ReplyComposer } from "./reply-composer";
import { RequestControls } from "./request-controls";

/** Older messages beyond this many are collapsed (04-screens § 11: 40 messages). */
const SHOWN = 6;
const LONG = 700;
/** The owner's first message, seen by the board on a phone: 4 lines (M-3). */
const OWNER_LONG = 240;
const STATUS_BADGE = { open: "badge-info", answered: "badge-success", closed: "badge-neutral" };

/**
 * One request (04-screens §§ 11–12): subject, category and status (board:
 * editable), the question it came from (the conversation stays private),
 * the messages with the board's avatar "za výbor", citation chips and the
 * "Návrh AI upravený výborem" meta line, then the composer. The thread is
 * marked read after 2 s in view.
 */
export async function ThreadPane({
  locale,
  buildingId,
  board,
  thread,
  listHref,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  board: boolean;
  thread: ThreadView;
  listHref: string;
  labels: InboxLabels;
}) {
  const t = await getTranslations({ locale, namespace: "Inbox" });
  const base = `/${locale}/b/${buildingId}`;
  const now = new Date();
  const hidden = Math.max(0, thread.messages.length - SHOWN);
  const bodyLabels: MessageBodyLabels = {
    privateSource: labels.thread.privateSource,
    privateSourceHint: labels.thread.privateSourceHint,
    citation: labels.thread.citation,
    page: labels.draft.page,
  };
  const ownerName = thread.authorName || labels.row.you;
  const author = [
    thread.authorName,
    thread.authorUnits ? t("thread.unit", { units: thread.authorUnits }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const message = (m: ThreadView["messages"][number], index: number) => {
    const fromBoard = m.isBoardReply;
    const isNew = !m.isOwn && thread.unreadBefore !== null && m.createdAt > thread.unreadBefore;
    const meta = [
      fromBoard && m.aiDrafted
        ? m.aiEdited
          ? labels.thread.aiEdited
          : labels.thread.aiUnedited
        : null,
      fromBoard && m.citations.length > 0
        ? t("thread.sources", { count: m.citations.length })
        : null,
    ].filter(Boolean);
    return (
      <li key={m.id} className="flex gap-3">
        <span
          aria-hidden
          className={`avatar shrink-0 ${fromBoard ? "bg-accent-subtle text-accent-ink" : ""}`}
        >
          {initials(m.authorName, "?")}
        </span>
        <article className="min-w-0 flex-1" aria-labelledby={`msg-${m.id}`}>
          <header className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p id={`msg-${m.id}`} className="text-sm font-semibold">
              {m.authorName || labels.row.you}
              {fromBoard ? (
                <span className="font-normal text-ink-muted"> · {labels.thread.forBoard}</span>
              ) : !board ? null : thread.authorUnits ? (
                <span className="font-normal text-ink-muted">
                  {" "}
                  · {t("thread.unit", { units: thread.authorUnits })}
                </span>
              ) : null}
              {isNew ? (
                <span className="badge badge-info ml-2">{labels.thread.newSince}</span>
              ) : null}
            </p>
            <time
              dateTime={m.createdAt.toISOString()}
              title={formatDateTime(locale, m.createdAt)}
              className="text-caption text-ink-muted tabular-nums"
            >
              {formatWhen(locale, m.createdAt, now)}
            </time>
          </header>
          <div className="mt-1">
            <ClampedText
              long={m.body.length > (board && index === 0 && !fromBoard ? OWNER_LONG : LONG)}
              phoneLines={board && index === 0 && !fromBoard ? 4 : 12}
              labels={{ more: labels.thread.more, less: labels.thread.less }}
            >
              <MessageBody base={base} body={m.body} citations={m.citations} labels={bodyLabels} />
            </ClampedText>
          </div>
          {meta.length > 0 ? (
            <p className="mt-1.5 text-caption text-ink-muted">{meta.join(" · ")}</p>
          ) : null}
          {fromBoard ? (
            <MessageSources base={base} citations={m.citations} labels={bodyLabels} />
          ) : null}
        </article>
      </li>
    );
  };

  return (
    <div className="flex max-w-(--container-reading) flex-col gap-5">
      <MarkRead locale={locale} buildingId={buildingId} requestId={thread.id} />
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-1">
          <Link
            href={listHref}
            className="btn btn-quiet btn-icon -ml-2.5 shrink-0 xl:hidden"
            aria-label={labels.thread.back}
          >
            <ArrowLeft aria-hidden strokeWidth={1.75} />
          </Link>
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-balance max-md:line-clamp-1">
              {typesetText(locale, thread.subject)}
            </h2>
            <p className="mt-1 text-caption text-ink-muted">
              {board ? `${author} · ` : null}
              <time dateTime={thread.createdAt.toISOString()}>
                {formatDateTime(locale, thread.createdAt)}
              </time>
            </p>
          </div>
        </div>
        {board ? (
          <RequestControls
            locale={locale}
            buildingId={buildingId}
            requestId={thread.id}
            status={thread.status}
            category={thread.category}
            labels={labels}
          />
        ) : (
          <p className="flex items-center gap-2 text-caption text-ink-muted">
            {labels.category[thread.category]}
            <span className={`badge ${STATUS_BADGE[thread.status]}`}>
              {labels.status[thread.status]}
            </span>
          </p>
        )}
      </header>

      {thread.originQuestion ? (
        <aside className="flex gap-2 rounded-container border border-line bg-surface p-3 text-sm">
          <MessageCircleQuestion
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-ink-muted"
            strokeWidth={1.75}
          />
          <div className="min-w-0">
            <p>
              <span className="text-ink-muted">
                {thread.isOwn ? labels.thread.originOwn : labels.thread.origin}
              </span>{" "}
              {locale === "cs" ? `„${thread.originQuestion}“` : `“${thread.originQuestion}”`}
            </p>
            {thread.isOwn && thread.answerConversationId ? (
              <Link
                href={`${base}/ask/${thread.answerConversationId}`}
                className="mt-1 inline-block text-accent-ink underline-offset-2 hover:underline"
              >
                {labels.thread.answerLink}
              </Link>
            ) : !thread.isOwn ? (
              <p className="mt-1 text-caption text-ink-muted">{labels.thread.originPrivate}</p>
            ) : null}
          </div>
        </aside>
      ) : null}

      <ol className="flex flex-col gap-6">
        {hidden > 0 ? (
          <li>
            <details className="group">
              <summary className="btn btn-quiet btn-sm -ml-2.5 cursor-pointer list-none">
                {t("thread.older", { count: hidden })}
              </summary>
              <ol className="mt-4 flex flex-col gap-6">
                {thread.messages.slice(0, hidden).map((m, i) => message(m, i))}
              </ol>
            </details>
          </li>
        ) : null}
        {thread.messages.slice(hidden).map((m, i) => message(m, i + hidden))}
      </ol>

      {thread.status === "closed" ? (
        <p className="text-caption text-ink-muted">{labels.reply.closed}</p>
      ) : null}
      <ReplyComposer
        locale={locale}
        buildingId={buildingId}
        requestId={thread.id}
        board={board}
        ownerName={ownerName}
        status={thread.status}
        labels={labels}
      />
      {board ? (
        <p className="hidden text-caption text-ink-muted xl:block">{labels.keys.hint}</p>
      ) : null}
    </div>
  );
}
