"use client";

import { ChevronDown, SquarePen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PdfViewerLabels } from "@/features/documents/components/pdf-viewer";
import { useOnline } from "@/components/ui/use-online";
import { marker, TURN_CAP, type AskEvent } from "@/lib/ask";
import { readAskEvents } from "../events";
import { fill, plural, type AskLabels } from "../labels";
import type { AskerScope, ClientAnswer, ClientTurn } from "../types";
import { AnswerView } from "./answer-view";
import { Composer } from "./composer";
import { EscalationDialog, type Escalation } from "./escalation-dialog";
import { HistoryMore } from "./history-more";
import { takeHandedQuestion } from "../pending";
import { SourcePanel, type PanelTab } from "./source-panel";

type Notice =
  | { kind: "limit" }
  | { kind: "building_limit" }
  | { kind: "rate"; seconds: number }
  | { kind: "cap" }
  | { kind: "conflict" }
  | { kind: "server" };

interface Panel {
  turnKey: string;
  n: number | null;
  tab: PanelTab;
}

const XL = "(min-width: 80rem)";
const PHONE = "(max-width: 47.99rem)";
/** RL_CHAT allows 10 questions a minute; the wait is shown as a countdown. */
const RATE_WAIT_S = 60;
const RATE_NOTICE: Notice = { kind: "rate", seconds: RATE_WAIT_S };

const emptyAnswer = (): ClientAnswer => ({
  id: null,
  status: "streaming",
  content: "",
  citations: [],
  sources: [],
  revoked: false,
  searchedDocuments: null,
  requestId: null,
});

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * The first answer of a new conversation navigates to the conversation's
 * URL, a new route segment: the loading state replaces the view and a new
 * one mounts. What the reader had on
 * screen (the streamed turns, the source panel, the "Zeptat se výboru"
 * sheet, a draft) is carried across: the view that created the
 * conversation keeps this copy current, and the next view to mount takes
 * it if it shows the same conversation and clears it either way. Only
 * effects write it, so it stays empty during server rendering.
 */
interface Carried {
  conversationId: string;
  turns: ClientTurn[];
  draft: string;
  notice: Notice | null;
  panel: Panel | null;
  announcement: string;
  escalation: Escalation | null;
  boardKeys: Map<string, string>;
}
let carried: Carried | null = null;

/**
 * The Ask screen (04-screens § 4): the conversation at reading width, the
 * composer at the bottom, sources in a side panel from 1280 px and in a
 * sheet below. A question appears at once; the answer streams in with its
 * markers; the sources list follows on `done`.
 */
export function AskView({
  locale,
  buildingId,
  scope,
  conversation,
  initialTurns,
  history,
  historyCursor = null,
  allowance,
  labels,
  viewerLabels,
}: {
  locale: "cs" | "en";
  buildingId: string;
  scope: AskerScope;
  conversation: { id: string; title: string; turnCount: number } | null;
  initialTurns: ClientTurn[];
  history: { id: string; title: string }[];
  /** More, older conversations exist (QA GAP-3). */
  historyCursor?: string | null;
  allowance: { left: number; total: number };
  labels: AskLabels;
  viewerLabels: PdfViewerLabels;
}) {
  const router = useRouter();
  const base = `/${locale}/b/${buildingId}/ask`;
  const [carry] = useState(() =>
    carried && carried.conversationId === conversation?.id ? carried : null,
  );
  const [conversationId, setConversationId] = useState(conversation?.id ?? null);
  const [turns, setTurns] = useState(carry?.turns ?? initialTurns);
  const [draft, setDraft] = useState(carry?.draft ?? "");
  const [notice, setNotice] = useState<Notice | null>(
    carry ? carry.notice : (conversation?.turnCount ?? 0) >= TURN_CAP ? { kind: "cap" } : null,
  );
  const [panel, setPanel] = useState<Panel | null>(carry?.panel ?? null);
  const [announcement, setAnnouncement] = useState(carry?.announcement ?? "");
  const [escalation, setEscalation] = useState<Escalation | null>(carry?.escalation ?? null);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const boardKeys = useRef(carry?.boardKeys ?? new Map<string, string>());
  /** Set when this view's first question created the conversation. */
  const created = useRef<string | null>(null);
  const wide = useMedia(XL);
  const phone = useMedia(PHONE);
  const online = useOnline();
  const streaming = turns.some((turn) => turn.answer?.status === "streaming");

  const updateAnswer = (key: string, change: (answer: ClientAnswer) => ClientAnswer) =>
    setTurns((all) =>
      all.map((turn) =>
        turn.key === key && turn.answer ? { ...turn, answer: change(turn.answer) } : turn,
      ),
    );

  // Carry the screen across the remount after the first answer.
  useEffect(() => {
    carried = null;
  }, []);
  useEffect(() => {
    if (!created.current) return;
    carried = {
      conversationId: created.current,
      turns,
      draft,
      notice,
      panel,
      announcement,
      escalation,
      boardKeys: boardKeys.current,
    };
  });

  // The rate-limit countdown (C§22.8) ticks once a second while it runs.
  const rateLimited = notice?.kind === "rate";
  useEffect(() => {
    if (!rateLimited) return;
    const timer = window.setInterval(() => {
      setNotice((current) =>
        current?.kind !== "rate"
          ? current
          : current.seconds <= 1
            ? null
            : { ...current, seconds: current.seconds - 1 },
      );
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [rateLimited]);

  // The sheet below 1280 px follows the panel state.
  useEffect(() => {
    const dialog = sheet.current;
    if (!dialog) return;
    if (panel && !wide && !dialog.open) dialog.showModal();
    if ((!panel || wide) && dialog.open) dialog.close();
  }, [panel, wide]);

  // Esc stops streaming; `n` starts a new question; [ ] step through sources.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
      if (event.key === "Escape" && streaming) abort.current?.abort();
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "n") {
        event.preventDefault();
        router.push(base);
      }
      if (panel?.n && (event.key === "[" || event.key === "]")) {
        const answer = turns.find((t) => t.key === panel.turnKey)?.answer;
        const next = panel.n + (event.key === "]" ? 1 : -1);
        if (answer && next >= 1 && next <= answer.citations.length) {
          setPanel({ ...panel, n: next, tab: "document" });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [streaming, panel, turns, router, base]);

  // A question from the home's ask box streams on arrival (04-screens § 3).
  const handed = useRef(false);
  useEffect(() => {
    if (handed.current || conversation) return;
    handed.current = true;
    const question = takeHandedQuestion(buildingId);
    if (question) void ask(question);
  });

  async function ask(question: string) {
    const key = crypto.randomUUID();
    setNotice(null);
    setDraft("");
    setTurns((all) => [
      ...all,
      {
        key,
        questionId: null,
        question,
        askedAt: new Date().toISOString(),
        answer: emptyAnswer(),
        sentToBoard: null,
      },
    ]);
    const controller = new AbortController();
    abort.current = controller;
    const dropTurn = (next: Notice) => {
      setTurns((all) => all.filter((turn) => turn.key !== key));
      setDraft(question);
      setNotice(next);
    };

    let response: Response;
    try {
      response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buildingId,
          conversationId,
          text: question,
          idempotencyKey: key,
          locale,
        }),
        signal: controller.signal,
      });
    } catch {
      dropTurn({ kind: "server" });
      return;
    }
    if (!response.ok || !response.body) {
      if (response.status === 401) window.location.reload();
      dropTurn(response.status === 429 ? RATE_NOTICE : { kind: "server" });
      return;
    }

    let searched: number | null = null;
    let finished: "complete" | "other" | null = null;
    let createdNow: string | null = null;
    const cited = new Set<number>();
    try {
      for await (const event of readAskEvents(response.body)) {
        handle(event);
      }
    } catch {
      // The reader stopped (Stop, or the connection dropped): keep what came.
    }
    updateAnswer(key, (answer) =>
      answer.status === "streaming" ? { ...answer, status: "complete" } : answer,
    );
    abort.current = null;
    if (finished === "complete") {
      setAnnouncement(
        fill(labels.answer.done, {
          sources: plural(locale, cited.size, labels.plural.sources),
        }),
      );
    }
    // A new conversation: navigate to its URL properly once the answer is
    // in, so the router's tree and the history entry agree (Back from a
    // cited document returns here). The address bar showed it since `meta`.
    if (createdNow) router.replace(`${base}/${createdNow}`, { scroll: false });
    else router.refresh();

    function handle(event: AskEvent) {
      switch (event.type) {
        case "meta":
          searched = event.searchedDocuments;
          if (!conversationId) {
            setConversationId(event.conversationId);
            created.current = event.conversationId;
            createdNow = event.conversationId;
            window.history.replaceState(null, "", `${base}/${event.conversationId}`);
          }
          setTurns((all) =>
            all.map((turn) =>
              turn.key === key ? { ...turn, questionId: event.questionId } : turn,
            ),
          );
          updateAnswer(key, (answer) => ({ ...answer, searchedDocuments: searched }));
          break;
        case "sources":
          updateAnswer(key, (answer) => ({ ...answer, sources: event.passages }));
          break;
        case "delta":
          updateAnswer(key, (answer) => ({ ...answer, content: answer.content + event.text }));
          break;
        case "citation":
          cited.add(event.citation.n);
          updateAnswer(key, (answer) => ({
            ...answer,
            content: answer.content + marker(event.citation.n),
            citations: answer.citations.some((c) => c.n === event.citation.n)
              ? answer.citations
              : [...answer.citations, event.citation],
            sources: answer.sources.map((s) =>
              s.chunkId === event.citation.chunkId ? { ...s, cited: event.citation.n } : s,
            ),
          }));
          break;
        case "not_found":
          finished = "other";
          updateAnswer(key, (answer) => ({ ...answer, status: "not_found", content: "" }));
          break;
        case "refused":
          finished = "other";
          updateAnswer(key, (answer) => ({
            ...answer,
            status: "refused",
            content: "",
            citations: [],
          }));
          break;
        case "error":
          finished = "other";
          if (event.code === "over_budget") dropTurn({ kind: "limit" });
          else if (event.code === "building_over_budget") dropTurn({ kind: "building_limit" });
          else if (event.code === "conversation_full") dropTurn({ kind: "cap" });
          else if (event.code === "conflict") dropTurn({ kind: "conflict" });
          else if (event.code === "rate_limited") dropTurn(RATE_NOTICE);
          else {
            updateAnswer(key, (answer) => ({
              ...answer,
              status: "failed",
              requestId: event.requestId ?? null,
            }));
          }
          break;
        case "done":
          finished ??= "complete";
          updateAnswer(key, (answer) => ({
            ...answer,
            id: event.answerId,
            status: answer.status === "streaming" ? "complete" : answer.status,
          }));
          break;
      }
    }
  }

  /** "Zeptat se výboru" opens the sheet; the same question keeps its key (one request). */
  function escalate(turn: ClientTurn) {
    if (!turn.questionId) return;
    const idempotencyKey = boardKeys.current.get(turn.questionId) ?? crypto.randomUUID();
    boardKeys.current.set(turn.questionId, idempotencyKey);
    setEscalation({
      questionId: turn.questionId,
      question: turn.question,
      answered: turn.answer?.status === "complete" && turn.answer.citations.length > 0,
      idempotencyKey,
    });
  }

  const markSent = (questionId: string, sent: { requestId: string; at: string }) =>
    setTurns((all) =>
      all.map((turn) => (turn.questionId === questionId ? { ...turn, sentToBoard: sent } : turn)),
    );

  const openPanel = (turnKey: string, n: number | null, tab: PanelTab) =>
    setPanel({ turnKey, n, tab });
  const panelAnswer = panel ? turns.find((t) => t.key === panel.turnKey)?.answer : null;
  const limitReached = allowance.left <= 0 || notice?.kind === "limit";
  const title = conversation?.title ?? turns[0]?.question ?? labels.empty.title;

  const panelBody =
    panel && panelAnswer ? (
      <SourcePanel
        locale={locale}
        buildingId={buildingId}
        answer={panelAnswer}
        selected={panel.n}
        tab={panel.tab}
        scope={scope}
        labels={labels}
        viewerLabels={viewerLabels}
        zoom={phone ? 1.5 : 1}
        onTab={(tab) => setPanel({ ...panel, tab })}
        onSelect={(n) => setPanel({ ...panel, n, tab: "document" })}
        onClose={() => setPanel(null)}
      />
    ) : null;

  return (
    <div
      data-wide
      className="-mx-4 -mt-6 flex min-h-[calc(100dvh-var(--topbar-height)-var(--tabbar-height))] md:-mx-6 md:min-h-dvh xl:-mx-10 xl:-mt-8 xl:-mb-10"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-(--z-sticky) flex h-14 items-center gap-3 border-b border-line bg-canvas/95 px-4 backdrop-blur-sm md:px-6">
          <button
            type="button"
            popoverTarget="ask-history"
            className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-semibold"
          >
            <span className="truncate">{title}</span>
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 text-ink-muted"
              strokeWidth={1.75}
            />
            <span className="sr-only">{labels.header.history}</span>
          </button>
          <div
            id="ask-history"
            popover="auto"
            className="m-0 mt-14 ml-4 w-80 max-w-[calc(100vw-2rem)] rounded-container border border-line bg-raised p-1 shadow-overlay"
          >
            <p className="px-2.5 py-2 text-caption font-medium text-ink-muted">
              {labels.header.history}
            </p>
            {history.length === 0 ? (
              <p className="px-2.5 pb-2 text-sm text-ink-muted">{labels.header.historyEmpty}</p>
            ) : (
              <ul>
                {history.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`${base}/${item.id}`}
                      className="block truncate rounded-control px-2.5 py-2 text-sm hover:bg-hover"
                      aria-current={item.id === conversationId ? "page" : undefined}
                    >
                      {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <HistoryMore
              locale={locale}
              buildingId={buildingId}
              base={base}
              cursor={historyCursor}
              currentId={conversationId}
              labels={{ older: labels.header.older }}
            />
          </div>
          {scope.role === "board" ? (
            <span className="hidden text-caption text-ink-muted lg:inline">
              {labels.header.boardScope}
            </span>
          ) : null}
          <Link href={base} className="btn btn-secondary btn-sm">
            <SquarePen aria-hidden strokeWidth={1.75} />
            {labels.header.new}
          </Link>
        </header>

        <div className="mx-auto w-full max-w-(--container-reading) flex-1 px-4 pt-5 pb-10 md:px-6 md:pt-8">
          {turns.length === 0 ? (
            <section className="flex flex-col gap-3 pt-4">
              <h1 className="text-heading font-semibold">{labels.empty.title}</h1>
              <p className="text-base text-ink-muted">{labels.empty.body}</p>
              <p className="mt-2 text-caption font-medium text-ink-muted">
                {labels.empty.examples}
              </p>
              <div className="flex flex-wrap gap-2">
                {[labels.empty.example1, labels.empty.example2, labels.empty.example3].map(
                  (example) => (
                    <button
                      key={example}
                      type="button"
                      className="btn btn-secondary btn-sm h-auto min-h-8 py-1.5 text-left whitespace-normal"
                      disabled={limitReached || !online}
                      onClick={() => void ask(example)}
                    >
                      {example}
                    </button>
                  ),
                )}
              </div>
              <p className="mt-4 text-caption text-ink-muted">{labels.empty.limits}</p>
            </section>
          ) : (
            turns.map((turn, index) => (
              <section
                key={turn.key}
                className={index > 0 ? "mt-8 border-t border-line pt-6" : undefined}
              >
                <div className="flex justify-end">
                  <p className="max-w-[85%] rounded-container bg-subtle px-3.5 py-2.5 text-base whitespace-pre-line">
                    {turn.question}
                  </p>
                </div>
                <p className="mt-1 text-right text-caption text-ink-muted">
                  <time dateTime={turn.askedAt}>
                    {new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "Europe/Prague",
                    }).format(new Date(turn.askedAt))}
                  </time>
                </p>
                {turn.answer ? (
                  <AnswerView
                    locale={locale}
                    buildingId={buildingId}
                    answer={turn.answer}
                    isBoard={scope.role === "board"}
                    labels={labels}
                    actions={{
                      onCite: (n) => openPanel(turn.key, n, "document"),
                      onLens: () => openPanel(turn.key, null, "lens"),
                      onStop: () => abort.current?.abort(),
                      onRetry: () => void ask(turn.question),
                      onEdit: () => {
                        setDraft(turn.question);
                        input.current?.focus();
                      },
                      onAskBoard:
                        scope.role === "owner" && turn.questionId
                          ? () => escalate(turn)
                          : undefined,
                      askBoardSent: turn.sentToBoard
                        ? {
                            href: `/${locale}/b/${buildingId}/inbox/${turn.sentToBoard.requestId}`,
                            at: turn.sentToBoard.at,
                          }
                        : null,
                    }}
                  />
                ) : null}
              </section>
            ))
          )}
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </div>

        <div className="sticky bottom-(--tabbar-height) z-(--z-sticky) bg-linear-to-t from-canvas from-70% to-canvas/0 pt-4 md:bottom-0">
          <div className="mx-auto w-full max-w-(--container-reading) px-4 pb-3 md:px-6 md:pb-5">
            <NoticeBox notice={notice} labels={labels} base={base} />
            {limitReached ? (
              <div
                className="rounded-container border border-warning-line bg-warning-subtle px-3.5 py-3 text-sm"
                role="status"
              >
                <p className="font-medium text-warning-ink">{labels.limit.title}</p>
                <p className="mt-0.5 text-ink">{labels.limit.body}</p>
              </div>
            ) : notice?.kind === "cap" ? null : (
              <Composer
                value={draft}
                onChange={setDraft}
                onSend={() => void ask(draft.trim())}
                disabled={streaming || rateLimited || notice?.kind === "building_limit"}
                offline={!online}
                isBoard={scope.role === "board"}
                allowance={allowance}
                inputRef={input}
                labels={labels}
              />
            )}
          </div>
        </div>
      </div>

      {panel && wide ? (
        <aside
          aria-label={labels.panel.label}
          className="sticky top-(--strip-height) hidden h-[calc(100dvh-var(--strip-height))] w-[32.5rem] shrink-0 flex-col border-l border-line bg-surface xl:flex"
        >
          {panelBody}
        </aside>
      ) : null}
      <dialog
        ref={sheet}
        aria-label={labels.panel.label}
        onClose={() => setPanel(null)}
        className="fixed inset-x-0 top-auto bottom-0 m-0 h-[88dvh] max-h-none w-full max-w-none rounded-t-sheet bg-raised p-0 shadow-modal backdrop:bg-scrim open:flex open:flex-col md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:w-[26.25rem] md:rounded-none"
      >
        <div
          aria-hidden
          className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong md:hidden"
        />
        <div className="min-h-0 flex-1">{panel && !wide ? panelBody : null}</div>
      </dialog>
      <EscalationDialog
        locale={locale}
        buildingId={buildingId}
        escalation={escalation}
        labels={labels}
        onClose={() => setEscalation(null)}
        onSent={markSent}
      />
    </div>
  );
}

function NoticeBox({
  notice,
  labels,
  base,
}: {
  notice: Notice | null;
  labels: AskLabels;
  base: string;
}) {
  if (!notice || notice.kind === "limit") return null;
  const box = "mb-2 rounded-container border px-3.5 py-3 text-sm";
  switch (notice.kind) {
    case "rate":
      return (
        <p className="mb-2 px-1 text-caption text-warning-ink" role="status">
          {fill(labels.rateLimited, { seconds: notice.seconds })}
        </p>
      );
    case "building_limit":
      return (
        <div className={`${box} border-warning-line bg-warning-subtle`} role="status">
          <p className="font-medium text-warning-ink">{labels.limit.title}</p>
          <p className="mt-0.5 text-ink">{labels.limit.building}</p>
        </div>
      );
    case "cap":
      return (
        <div className={`${box} border-line bg-surface`} role="status">
          <p>{labels.cap}</p>
          <Link href={base} className="btn btn-primary btn-sm mt-2">
            {labels.header.new}
          </Link>
        </div>
      );
    case "conflict":
      return (
        <p className={`${box} border-line bg-surface`} role="status">
          {labels.conflict}
        </p>
      );
    case "server":
      return (
        <p className={`${box} border-danger-line bg-danger-subtle`} role="alert">
          {labels.serverError}
        </p>
      );
  }
}
