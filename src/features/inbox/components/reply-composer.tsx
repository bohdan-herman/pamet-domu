"use client";

import { Popover } from "@base-ui/react/popover";
import { LoaderCircle, Lock, RefreshCw, Sparkles, Square, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Alert } from "@/components/ui/form-alert";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toaster";
import { useOnline } from "@/components/ui/use-online";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";
import type { Citation } from "@/lib/ask";
import {
  BODY_MAX,
  citedNumbers,
  removeSource,
  removeSourceAndSentences,
  REQUEST_STATUSES,
  type DraftEvent,
  type RequestStatus,
} from "@/lib/inbox";
import { readSseEvents } from "@/lib/sse";
import { replyAction } from "../actions";
import { EMPTY_REPLY, useKeptReply, useOpenNext } from "../reply-store";
import { fill, plural, type InboxLabels } from "../labels";

type DraftState =
  | "idle"
  | "generating"
  | "ready"
  | "failed"
  | "over_budget"
  | "rate_limited"
  | "not_found"
  | "refused";

/**
 * The reply composer of a thread (04-screens §§ 11–12, C§24). Owners write
 * plain follow-ups. The board can stream a draft from the documents the
 * board sees: the text arrives with `[n]` source tokens, "Zdroje návrhu"
 * lists them with remove buttons, a board-only source raises the warning
 * with "Odebrat zdroj n a větu", and an unedited draft asks "Odeslat návrh
 * beze změn?" before it is sent. Nothing is ever sent without a press of
 * [Odeslat]. Offline, the text stays in this tab (sessionStorage) and the
 * button says why it is disabled.
 */
export function ReplyComposer({
  locale,
  buildingId,
  requestId,
  board,
  ownerName,
  status,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  requestId: string;
  board: boolean;
  ownerName: string;
  status: RequestStatus;
  labels: InboxLabels;
}) {
  const router = useRouter();
  const online = useOnline();
  const [kept, setKept] = useKeptReply(requestId);
  const [draft, setDraft] = useState<DraftState>("idle");
  const [injection, setInjection] = useState(false);
  const [statusAfter, setStatusAfter] = useState<RequestStatus>(
    status === "closed" ? "closed" : "answered",
  );
  const [openNext, setOpenNext] = useOpenNext();
  const [sendError, setSendError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, startSending] = useTransition();
  const spinner = useDelayedSpinner(sending);
  const abort = useRef<AbortController | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);

  useEffect(() => () => abort.current?.abort(), []);
  usePageshowReset(() => {
    setConfirming(false);
    if (draft === "generating") setDraft("ready");
  });

  const edited = kept.aiDrafted && kept.text.trim() !== kept.draftBase.trim();
  const cited = citedNumbers(kept.text);
  const bySource = new Map(kept.sources.map((s) => [s.n, s]));
  const citedSources = cited.flatMap((n) => {
    const source = bySource.get(n);
    return source ? [source] : [];
  });
  const boardOnly = citedSources.find((s) => s.visibility === "board");
  const generating = draft === "generating";

  const setText = (text: string) => setKept((k) => ({ ...k, text }));

  async function startDraft() {
    if (generating || !online) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setDraft("generating");
    setInjection(false);
    setSendError(null);
    let text = "";
    const sources: Citation[] = [];
    setKept({ text: "", sources: [], aiDrafted: true, draftBase: "" });
    let finished: DraftState = "ready";
    try {
      const response = await fetch(`/api/b/${buildingId}/requests/${requestId}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), locale }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        if (response.status === 401) window.location.reload();
        finished = response.status === 429 ? "rate_limited" : "failed";
      } else {
        for await (const event of readSseEvents<DraftEvent>(response.body)) {
          if (event.type === "meta") setInjection(event.injectionSuspected);
          else if (event.type === "delta") text += event.text;
          else if (event.type === "citation") {
            if (!sources.some((s) => s.n === event.citation.n)) sources.push(event.citation);
            text += `[${event.citation.n}]`;
          } else if (event.type === "not_found") finished = "not_found";
          else if (event.type === "refused") {
            finished = "refused";
            text = "";
          } else if (event.type === "error") {
            finished =
              event.code === "over_budget" || event.code === "building_over_budget"
                ? "over_budget"
                : event.code === "rate_limited"
                  ? "rate_limited"
                  : "failed";
          }
          if (event.type === "delta" || event.type === "citation") {
            setKept({ text, sources: [...sources], aiDrafted: true, draftBase: text });
          }
        }
      }
    } catch {
      // [Zastavit] keeps what arrived; anything else is a failed draft.
      if (!controller.signal.aborted) finished = "failed";
    }
    const usable = finished === "ready" && text.trim() !== "";
    setKept(
      usable
        ? { text: text.trim(), sources, aiDrafted: true, draftBase: text.trim() }
        : { text: "", sources: [], aiDrafted: false, draftBase: "" },
    );
    setDraft(
      usable || finished !== "ready" ? finished : controller.signal.aborted ? "idle" : "failed",
    );
    if (abort.current === controller) abort.current = null;
  }

  const stop = () => abort.current?.abort();

  function send(confirmed: boolean) {
    if (sending || !online) return;
    if (kept.text.trim() === "") {
      setFieldError(labels.reply.textError);
      textarea.current?.focus();
      return;
    }
    if (board && kept.aiDrafted && !edited && !confirmed) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setSendError(null);
    setFieldError(null);
    startSending(async () => {
      const result = await replyAction(locale, {
        buildingId,
        requestId,
        text: kept.text,
        citations: citedSources.map((s) => ({
          n: s.n,
          chunkId: s.chunkId,
          page: s.page,
          charStart: s.charStart,
          charEnd: s.charEnd,
          quote: s.quote ?? "",
        })),
        aiDrafted: kept.aiDrafted,
        aiEdited: edited,
        confirmed,
        statusAfter: board ? statusAfter : null,
      });
      if (!result.ok) {
        if (result.fields?.text) setFieldError(result.fields.text);
        else setSendError(result.message);
        return;
      }
      setKept(EMPTY_REPLY);
      setDraft("idle");
      setInjection(false);
      toast(result.message);
      if (board && openNext && result.nextId) {
        router.push(`/${locale}/b/${buildingId}/inbox/${result.nextId}`);
      }
    });
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send(false);
    } else if (event.key === "Escape") {
      event.currentTarget.blur();
    }
  };

  const draftNotice =
    draft === "failed"
      ? labels.draft.failed
      : draft === "over_budget"
        ? labels.draft.overBudget
        : draft === "rate_limited"
          ? labels.draft.rateLimited
          : draft === "not_found"
            ? labels.draft.notFound
            : draft === "refused"
              ? labels.draft.refused
              : null;
  const sourcesText =
    citedSources.length === 0
      ? labels.draft.noSources
      : plural(locale, citedSources.length, labels.draft.sources);
  const showDraftFrame = board && (generating || kept.aiDrafted);

  return (
    <section aria-labelledby="reply-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="reply-title" className="text-lead font-semibold">
          {board ? labels.reply.boardTitle : labels.reply.ownerTitle}
        </h2>
        <p className="text-caption text-ink-muted">
          {board
            ? fill(labels.reply.boardAudience, { name: ownerName })
            : labels.reply.ownerAudience}
        </p>
      </div>

      {board && !showDraftFrame ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            data-inbox-draft
            className="btn btn-secondary self-start"
            onClick={() => void startDraft()}
            disabled={!online}
          >
            <Sparkles aria-hidden strokeWidth={1.75} />
            {labels.draft.start}
          </button>
          {kept.text.trim() !== "" ? (
            <p className="text-caption text-ink-muted">{labels.draft.replace}</p>
          ) : null}
        </div>
      ) : null}

      {draftNotice ? (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <Alert tone={draft === "failed" ? "danger" : "info"}>{draftNotice}</Alert>
          {draft === "failed" ? (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => void startDraft()}
            >
              <RefreshCw aria-hidden strokeWidth={1.75} />
              {labels.reply.retry}
            </button>
          ) : null}
        </div>
      ) : null}

      <div
        className={
          showDraftFrame
            ? `flex flex-col gap-3 rounded-container border p-3 ${edited ? "border-line-strong" : "border-dashed border-accent-line"}`
            : "flex flex-col gap-3"
        }
      >
        {showDraftFrame ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption font-medium text-ink-muted" aria-live="polite">
              {generating
                ? labels.draft.generating
                : edited
                  ? fill(labels.draft.edited, { sources: sourcesText })
                  : fill(labels.draft.header, { sources: sourcesText })}
            </p>
            {generating ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={stop}>
                <Square aria-hidden strokeWidth={1.75} />
                {labels.draft.stop}
              </button>
            ) : (
              <button
                type="button"
                data-inbox-draft
                className="btn btn-quiet btn-sm"
                onClick={() => void startDraft()}
                disabled={!online}
              >
                <RefreshCw aria-hidden strokeWidth={1.75} />
                {labels.draft.again}
              </button>
            )}
          </div>
        ) : null}
        {showDraftFrame && injection ? <Alert tone="info">{labels.draft.injection}</Alert> : null}

        <label htmlFor="reply-text" className="sr-only">
          {labels.reply.label}
        </label>
        <textarea
          ref={textarea}
          id="reply-text"
          className="input min-h-40"
          rows={8}
          maxLength={BODY_MAX}
          placeholder={labels.reply.placeholder}
          value={kept.text}
          readOnly={generating}
          aria-busy={generating || undefined}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "reply-text-error" : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setFieldError(null);
          }}
          onKeyDown={onKeyDown}
        />
        {fieldError ? (
          <p id="reply-text-error" className="field-error">
            {fieldError}
          </p>
        ) : null}

        {board && citedSources.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-caption font-medium text-ink-muted">{labels.draft.sourcesTitle}</h3>
            <ol className="flex flex-col gap-1">
              {citedSources.map((s) => (
                <li key={s.n} className="flex items-center gap-2 text-sm">
                  <span className="cite ml-0">
                    {s.visibility === "board" ? (
                      <Lock aria-hidden className="size-3" strokeWidth={1.75} />
                    ) : null}
                    {s.n}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {s.title}
                    {s.heading ? `, ${s.heading}` : ""} ·{" "}
                    {fill(labels.draft.page, { page: s.page })}
                    {s.visibility === "board" ? (
                      <span className="text-ink-muted"> · {labels.draft.boardOnly}</span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={fill(labels.draft.removeSource, { n: s.n })}
                    onClick={() => setText(removeSource(kept.text, s.n))}
                  >
                    <X aria-hidden strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {board && boardOnly ? (
          <div className="flex flex-col gap-2 rounded-control border border-warning-line bg-warning-subtle p-3 text-sm text-warning-ink fade-in">
            <p className="flex items-start gap-2">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
              {fill(labels.draft.warning, { name: ownerName, n: boardOnly.n })}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm self-start"
              onClick={() => setText(removeSourceAndSentences(kept.text, boardOnly.n))}
            >
              {fill(labels.draft.removeSentence, { n: boardOnly.n })}
            </button>
          </div>
        ) : null}

        {showDraftFrame ? (
          <p className="text-caption text-ink-muted">{labels.draft.legal}</p>
        ) : null}
      </div>

      {sendError ? (
        <div className="flex flex-wrap items-center gap-2">
          <Alert tone="danger">{sendError}</Alert>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => send(false)}>
            {labels.reply.retry}
          </button>
        </div>
      ) : null}
      {!online ? <Alert tone="info">{labels.reply.offline}</Alert> : null}

      <div className="z-(--z-nav) flex flex-wrap items-center justify-end gap-3 max-lg:sticky max-lg:bottom-0 max-lg:-mx-4 max-lg:border-t max-lg:border-line max-lg:bg-canvas max-lg:px-4 max-lg:py-3 max-md:bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))]">
        {board ? (
          <label className="mr-auto flex items-center gap-2 text-sm">
            {labels.reply.statusAfter}
            <select
              className="input h-8 w-auto"
              value={statusAfter}
              onChange={(e) => setStatusAfter(e.target.value as RequestStatus)}
            >
              {REQUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {labels.status[s]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {board ? (
          <label className="hidden items-center gap-2 text-caption text-ink-muted lg:flex">
            <input
              type="checkbox"
              checked={openNext}
              onChange={(e) => setOpenNext(e.target.checked)}
            />
            {labels.reply.nextAfter}
          </label>
        ) : null}
        <span className="hidden text-caption text-ink-muted lg:inline">
          {labels.reply.shortcut}
        </span>
        <Popover.Root open={confirming} onOpenChange={setConfirming}>
          <button
            ref={sendButton}
            type="button"
            className="btn btn-primary max-lg:flex-1"
            aria-busy={sending || undefined}
            aria-disabled={!online || generating || undefined}
            onClick={() => send(false)}
          >
            {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
            <span className="lg:hidden">{labels.reply.sendSticky}</span>
            <span className="max-lg:hidden">{labels.reply.send}</span>
          </button>
          <Popover.Portal>
            <Popover.Positioner
              anchor={sendButton}
              side="top"
              align="end"
              sideOffset={8}
              className="z-(--z-overlay)"
            >
              <Popover.Popup className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-container border border-line bg-raised p-4 shadow-overlay outline-none">
                <Popover.Title className="text-sm font-semibold">
                  {labels.draft.confirmTitle}
                </Popover.Title>
                <Popover.Description className="text-sm text-ink-muted">
                  {fill(labels.draft.confirmBody, { name: ownerName })}
                </Popover.Description>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setConfirming(false);
                      textarea.current?.focus();
                    }}
                  >
                    {labels.draft.confirmEdit}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => send(true)}
                  >
                    {labels.draft.confirmSend}
                  </button>
                </div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </section>
  );
}
