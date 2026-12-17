"use client";

import {
  Eye,
  EyeOff,
  LoaderCircle,
  PenLine,
  RefreshCw,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
} from "react";
import { Alert } from "@/components/ui/form-alert";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toaster";
import { useOnline } from "@/components/ui/use-online";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";
import {
  BODY_MAX,
  citedNumbers,
  removeSource,
  removeSourceAndSentences,
  REQUEST_STATUSES,
  type DraftEvent,
  type RequestStatus,
} from "@/lib/inbox";
import { droppedSources, markerEdit, orphanMarkers, restoreMarkers } from "@/lib/reply-markers";
import { readSseEvents } from "@/lib/sse";
import { typeset } from "@/lib/typeset";
import { VisibilityMark } from "@/features/documents/components/visibility-mark";
import { replyAction } from "../actions";
import { EMPTY_REPLY, useKeptReply, useOpenNext, type DraftSourceRef } from "../reply-store";
import { fill, plural, type InboxLabels } from "../labels";
import { SendConfirm } from "./send-confirm";

type DraftState =
  | "idle"
  | "generating"
  | "ready"
  | "failed"
  | "over_budget"
  | "rate_limited"
  | "not_found"
  | "refused";

/** A source whose last marker an edit removed, with what "Vrátit" needs. */
interface Removed {
  ns: number[];
  before: string;
  after: string;
}

const REMOVED_MS = 10_000;

/**
 * The reply composer of a thread (04-screens §§ 11–12, C§24). Owners write
 * plain follow-ups. The board can stream a draft from the documents the
 * request's author may open (or, when the board asks, from everything the
 * board sees): the text arrives with `[n]` source tokens, which the
 * textarea keeps atomic (design review M8, verdict (b)): Backspace next to
 * one selects it, a second press deletes it, typing inside one is refused.
 * "Zdroje návrhu" is reconciled with the text both ways and shows each
 * source's audience; a source the author cannot open raises the warning
 * with "Odebrat zdroj n a větu"; a marker without a source blocks sending;
 * an unedited draft asks "Odeslat návrh beze změn?". Nothing is ever sent
 * without a press of [Odeslat]. Offline, the text stays in this tab
 * (sessionStorage) and the button says why it is disabled.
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
  const [hiddenIncluded, setHiddenIncluded] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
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
  const caret = useRef<number | null>(null);
  const removedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      abort.current?.abort();
      if (removedTimer.current) clearTimeout(removedTimer.current);
    },
    [],
  );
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
  const hiddenSources = citedSources.filter((s) => !s.recipientVisible);
  const orphans = board
    ? orphanMarkers(
        kept.text,
        kept.sources.map((s) => s.n),
      )
    : [];
  const generating = draft === "generating";

  /**
   * Every edit of the text goes through here: a source that loses its last
   * marker leaves "Zdroje návrhu" with a 10 s "Zdroj n odebrán. [Vrátit]".
   */
  const applyText = (text: string) => {
    const known = new Set(kept.sources.map((s) => s.n));
    const ns = droppedSources(kept.text, text).filter((n) => known.has(n));
    if (ns.length > 0) {
      if (removedTimer.current) clearTimeout(removedTimer.current);
      setRemoved({ ns, before: kept.text, after: text });
      removedTimer.current = setTimeout(() => setRemoved(null), REMOVED_MS);
    }
    setKept((k) => ({ ...k, text }));
  };
  const applyTextRef = useRef(applyText);
  useLayoutEffect(() => {
    applyTextRef.current = applyText;
  });

  const undoRemoved = () => {
    if (!removed) return;
    let text = kept.text;
    for (const n of removed.ns) text = restoreMarkers(removed.before, removed.after, text, n);
    setKept((k) => ({ ...k, text }));
    setRemoved(null);
    textarea.current?.focus();
  };

  // Markers are atomic (verdict (b), condition 1): the native beforeinput
  // carries the input type React's synthetic event lacks.
  useEffect(() => {
    const el = textarea.current;
    if (!el || !board) return;
    const onBeforeInput = (event: InputEvent) => {
      const edit = markerEdit(
        el.value,
        { start: el.selectionStart, end: el.selectionEnd },
        event.inputType,
        event.data ?? event.dataTransfer?.getData("text/plain") ?? null,
      );
      if (edit.kind === "allow") return;
      event.preventDefault();
      if (edit.kind === "select") el.setSelectionRange(edit.start, edit.end);
      else if (edit.kind === "replace") {
        caret.current = edit.caret;
        applyTextRef.current(edit.text);
      }
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, [board]);

  useLayoutEffect(() => {
    if (caret.current === null) return;
    textarea.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [kept.text]);

  async function startDraft(includeHidden = false) {
    if (generating || !online) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setDraft("generating");
    setHiddenIncluded(includeHidden);
    setRemoved(null);
    setInjection(false);
    setSendError(null);
    let text = "";
    const sources: DraftSourceRef[] = [];
    const visibleTo = new Map<string, boolean>();
    setKept({ text: "", sources: [], aiDrafted: true, draftBase: "" });
    let finished: DraftState = "ready";
    try {
      const response = await fetch(`/api/b/${buildingId}/requests/${requestId}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), locale, includeHidden }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        if (response.status === 401) window.location.reload();
        finished = response.status === 429 ? "rate_limited" : "failed";
      } else {
        for await (const event of readSseEvents<DraftEvent>(response.body)) {
          if (event.type === "meta") setInjection(event.injectionSuspected);
          else if (event.type === "sources") {
            for (const p of event.passages) visibleTo.set(p.chunkId, p.recipientVisible);
          } else if (event.type === "delta") text += event.text;
          else if (event.type === "citation") {
            if (!sources.some((s) => s.n === event.citation.n)) {
              sources.push({
                ...event.citation,
                // Unknown ⇒ hidden: the warning errs on the safe side.
                recipientVisible: visibleTo.get(event.citation.chunkId) ?? false,
              });
            }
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
    // Verdict (b), condition 3: a marker that leads nowhere blocks sending.
    if (orphans.length > 0) {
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
            ? fill(hiddenIncluded ? labels.draft.notFoundHidden : labels.draft.notFound, {
                name: ownerName,
              })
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
            <PenLine aria-hidden className="size-4" strokeWidth={1.75} />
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
              onClick={() => void startDraft(hiddenIncluded)}
            >
              <RefreshCw aria-hidden strokeWidth={1.75} />
              {labels.reply.retry}
            </button>
          ) : null}
          {draft === "not_found" && !hiddenIncluded ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm h-auto min-h-8 py-1 text-left whitespace-normal"
              onClick={() => void startDraft(true)}
            >
              <Eye aria-hidden strokeWidth={1.75} />
              {labels.draft.includeHidden}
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
                ? hiddenIncluded
                  ? labels.draft.generatingHidden
                  : fill(labels.draft.generating, { name: ownerName })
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
              <span className="flex flex-wrap items-center gap-1">
                {hiddenIncluded ? null : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm h-auto min-h-8 py-1 text-left whitespace-normal"
                    onClick={() => void startDraft(true)}
                    disabled={!online}
                  >
                    <Eye aria-hidden strokeWidth={1.75} />
                    {labels.draft.includeHidden}
                  </button>
                )}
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
              </span>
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
          aria-invalid={fieldError || orphans.length > 0 ? true : undefined}
          aria-describedby={
            [fieldError ? "reply-text-error" : null, orphans.length > 0 ? "reply-orphans" : null]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onChange={(e) => {
            applyText(e.target.value);
            setFieldError(null);
          }}
          onKeyDown={onKeyDown}
        />
        {fieldError ? (
          <p id="reply-text-error" className="field-error">
            {fieldError}
          </p>
        ) : null}
        {orphans.length > 0 ? (
          <div id="reply-orphans" className="flex flex-col gap-0.5" aria-live="polite">
            {orphans.map((marker) => (
              <p key={marker} className="field-error">
                {fill(labels.draft.orphan, { marker })}
              </p>
            ))}
          </div>
        ) : null}
        {removed ? (
          <p
            className="flex flex-wrap items-center gap-2 text-caption text-ink-muted"
            role="status"
          >
            {removed.ns.map((n) => fill(labels.draft.removed, { n })).join(" ")}
            <button type="button" className="btn btn-quiet btn-sm" onClick={undoRemoved}>
              {labels.draft.undo}
            </button>
          </p>
        ) : null}

        {board && citedSources.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-caption font-medium text-ink-muted">{labels.draft.sourcesTitle}</h3>
            <ol className="flex flex-col gap-1">
              {citedSources.map((s) => (
                <li key={s.n} className="flex items-start gap-2 text-sm">
                  <span className="cite mt-0.5 ml-0">{s.n}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="line-clamp-2">
                      {typeset(locale, s.title)}
                      {s.heading ? `, ${s.heading}` : ""} ·{" "}
                      <span className="whitespace-nowrap">
                        {fill(labels.draft.page, { page: s.page })}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2">
                      <VisibilityMark
                        visibility={s.visibility}
                        label={
                          s.visibility === "unit"
                            ? fill(labels.draft.vis.unit, { unit: s.unitLabel ?? "" })
                            : labels.draft.vis[s.visibility]
                        }
                      />
                      {s.recipientVisible ? null : (
                        <span className="inline-flex items-center gap-1 text-caption text-warning-ink">
                          <EyeOff aria-hidden className="size-3.5" strokeWidth={1.75} />
                          {fill(labels.draft.hiddenMark, { name: ownerName })}
                        </span>
                      )}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={fill(labels.draft.removeSource, { n: s.n })}
                    onClick={() => applyText(removeSource(kept.text, s.n))}
                  >
                    <X aria-hidden strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {board
          ? hiddenSources.map((hidden) => (
              <div
                key={hidden.n}
                role="alert"
                className="flex flex-col gap-2 rounded-control border border-warning-line bg-warning-subtle p-3 text-sm text-warning-ink fade-in"
              >
                <p className="flex items-start gap-2">
                  <TriangleAlert
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0"
                    strokeWidth={1.75}
                  />
                  {typeset(locale, fill(labels.draft.warning, { name: ownerName, n: hidden.n }))}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm self-start"
                  onClick={() => applyText(removeSourceAndSentences(kept.text, hidden.n))}
                >
                  {fill(labels.draft.removeSentence, { n: hidden.n })}
                </button>
              </div>
            ))
          : null}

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

      <div className="sticky bottom-0 z-(--z-nav) flex items-center justify-end gap-3 border-t border-line bg-canvas py-3 max-md:bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] max-md:-mx-4 max-md:px-4 md:flex-wrap">
        {board ? (
          <label className="flex items-center gap-2 text-sm md:mr-auto">
            <span className="max-md:sr-only">{labels.reply.statusAfter}</span>
            <select
              className="input h-11 w-auto md:h-8"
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
        <button
          ref={sendButton}
          type="button"
          className="btn btn-primary max-lg:flex-1"
          aria-busy={sending || undefined}
          // Orphan markers block sending (verdict (b)); say so, not just refocus (N-10).
          aria-disabled={!online || generating || orphans.length > 0 || undefined}
          aria-describedby={orphans.length > 0 ? "reply-orphans" : undefined}
          onClick={() => send(false)}
        >
          {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
          <span className="lg:hidden">{labels.reply.sendSticky}</span>
          <span className="max-lg:hidden">{labels.reply.send}</span>
        </button>
        <SendConfirm
          open={confirming}
          onOpenChange={setConfirming}
          anchor={sendButton}
          title={labels.draft.confirmTitle}
          body={fill(labels.draft.confirmBody, { name: ownerName })}
          edit={labels.draft.confirmEdit}
          send={labels.draft.confirmSend}
          onEdit={() => {
            setConfirming(false);
            textarea.current?.focus();
          }}
          onSend={() => send(true)}
        />
      </div>
    </section>
  );
}
