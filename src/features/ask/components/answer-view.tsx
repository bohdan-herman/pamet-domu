"use client";

import {
  CircleAlert,
  Copy,
  History,
  Layers,
  LockKeyhole,
  MessageCircleQuestion,
  RotateCw,
  Square,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "@/components/ui/toaster";
import { plainAnswer, type Citation } from "@/lib/ask";
import { formatTime } from "@/lib/format";
import { fill, plural, type AskLabels } from "../labels";
import type { ClientAnswer } from "../types";
import { visibilityLabel } from "./lens";
import { MarkdownView } from "./markdown-view";

export interface AnswerActions {
  onCite: (n: number) => void;
  onLens: () => void;
  onStop: () => void;
  onRetry: () => void;
  onEdit: () => void;
  /** Absent for the board: it is the board. */
  onAskBoard?: () => void;
  /** Sent already: "Odesláno výboru 20:42 · Zobrazit požadavek" (04-screens § 13). */
  askBoardSent: { href: string; at: string } | null;
}

/**
 * One answer in all its states (C§22.3, § 22.8): streaming with a caret and
 * Stop; complete with verdict, body, sources, actions and the legal line;
 * not covered, refused and failed boxes; the revoked banner.
 */
export function AnswerView({
  locale,
  buildingId,
  answer,
  isBoard,
  labels,
  actions,
}: {
  locale: string;
  buildingId: string;
  answer: ClientAnswer;
  isBoard: boolean;
  labels: AskLabels;
  actions: AnswerActions;
}) {
  const [showPartial, setShowPartial] = useState(false);
  const askBoardButton = (primary: boolean) =>
    actions.askBoardSent ? (
      <p className="flex min-h-8 items-center gap-1.5 px-2.5 text-sm text-ink-muted">
        <MessageCircleQuestion aria-hidden className="size-4" strokeWidth={1.75} />
        {fill(labels.escalate.sentAt, { time: formatTime(new Date(actions.askBoardSent.at)) })}
        {" · "}
        <Link
          href={actions.askBoardSent.href}
          className="text-accent-ink underline underline-offset-2"
        >
          {labels.escalate.view}
        </Link>
      </p>
    ) : actions.onAskBoard ? (
      <button
        type="button"
        className={primary ? "btn btn-primary" : "btn btn-quiet btn-sm"}
        onClick={actions.onAskBoard}
      >
        <MessageCircleQuestion aria-hidden strokeWidth={1.75} />
        {labels.answer.askBoard}
      </button>
    ) : null;

  if (answer.status === "not_found") {
    return (
      <article className="mt-4">
        <div className="rounded-container border border-line bg-surface p-4">
          <p className="text-lead font-medium">{labels.notFound.title}</p>
          <p className="mt-1.5 text-base text-ink-muted">{labels.notFound.body}</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {askBoardButton(true)}
            <button type="button" className="btn btn-secondary" onClick={actions.onEdit}>
              {labels.notFound.edit}
            </button>
          </div>
          {actions.onAskBoard ? (
            <p className="mt-3 text-caption text-ink-muted">{labels.notFound.boardSees}</p>
          ) : null}
        </div>
        {answer.searchedDocuments !== null ? (
          <button
            type="button"
            className="btn btn-quiet btn-sm mt-2 -ml-2.5 h-auto min-h-8 py-1.5 text-left whitespace-normal"
            onClick={actions.onLens}
          >
            <Layers aria-hidden strokeWidth={1.75} />
            {plural(locale, answer.searchedDocuments, labels.plural.searched)}
          </button>
        ) : null}
        <p className="mt-1 text-caption text-ink-muted">{labels.notFound.free}</p>
      </article>
    );
  }

  if (answer.status === "refused") {
    return (
      <article className="mt-4 rounded-container border border-line bg-surface p-4">
        <p className="text-lead font-medium">{labels.refused.title}</p>
        <p className="mt-1.5 text-base text-ink-muted">{labels.refused.body}</p>
        {actions.onAskBoard ? <div className="mt-4">{askBoardButton(true)}</div> : null}
      </article>
    );
  }

  if (answer.status === "failed") {
    return (
      <article className="mt-4">
        <div
          className="rounded-container border border-danger-line bg-danger-subtle p-4"
          role="alert"
        >
          <p className="flex items-center gap-2 text-base font-medium text-danger-ink">
            <CircleAlert aria-hidden className="size-5" strokeWidth={1.75} />
            {labels.failed.title}
          </p>
          <p className="mt-1 text-sm text-ink">{labels.failed.body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={actions.onRetry}>
              <RotateCw aria-hidden strokeWidth={1.75} />
              {labels.failed.retry}
            </button>
            {answer.content && !showPartial ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowPartial(true)}
              >
                {labels.failed.showPartial}
              </button>
            ) : null}
          </div>
          {answer.requestId ? (
            <p className="mt-2 text-caption text-ink-muted">
              {fill(labels.failed.code, { id: answer.requestId })}
            </p>
          ) : null}
        </div>
        {showPartial ? (
          <div className="mt-4 text-ink-muted">
            <MarkdownView
              content={answer.content}
              buildingId={buildingId}
              citations={answer.citations}
              labels={labels}
              onCite={actions.onCite}
            />
          </div>
        ) : null}
      </article>
    );
  }

  const streaming = answer.status === "streaming";
  const sources = plural(locale, answer.citations.length, labels.plural.sources);
  const copy = async () => {
    const lines = answer.citations.map(
      (c) =>
        `[${c.n}] ${c.title}${c.heading ? `, ${c.heading}` : ""}, ${fill(labels.source.page, { page: c.page })}`,
    );
    await navigator.clipboard.writeText([plainAnswer(answer.content), "", ...lines].join("\n"));
    toast(labels.answer.copied);
  };

  return (
    <article className="mt-4" aria-busy={streaming}>
      {answer.revoked ? (
        <div
          className="mb-3 rounded-container border border-warning-line bg-warning-subtle px-3.5 py-3 text-sm"
          role="status"
        >
          <p>{labels.revoked.body}</p>
          <button
            type="button"
            className="btn btn-ghost btn-sm mt-2 -ml-2.5"
            onClick={actions.onRetry}
          >
            {labels.revoked.again}
          </button>
        </div>
      ) : null}
      <p className="text-caption text-ink-muted">
        {streaming ? labels.answer.streaming : fill(labels.answer.meta, { sources })}
      </p>
      <div className="mt-1.5">
        <MarkdownView
          content={answer.content}
          buildingId={buildingId}
          citations={answer.citations}
          labels={labels}
          onCite={actions.onCite}
        />
        {streaming ? <span aria-hidden className="caret" /> : null}
      </div>

      {streaming ? (
        <div className="mt-5 flex items-center gap-3">
          <button type="button" className="btn btn-secondary btn-sm" onClick={actions.onStop}>
            <Square aria-hidden strokeWidth={1.75} />
            {labels.answer.stop}
          </button>
          <span className="text-caption text-ink-muted">{labels.answer.sourcesLater}</span>
        </div>
      ) : (
        <>
          {answer.citations.length > 0 ? (
            <>
              <h2 className="mt-6 text-sm font-semibold">{labels.answer.sources}</h2>
              <ol className="mt-1">
                {answer.citations.map((citation) => (
                  <SourceRow
                    key={citation.n}
                    citation={citation}
                    isBoard={isBoard}
                    labels={labels}
                    onCite={actions.onCite}
                  />
                ))}
              </ol>
            </>
          ) : null}
          <div className="mt-3 -ml-2.5 flex flex-wrap items-center gap-x-1 gap-y-1">
            <button type="button" className="btn btn-quiet btn-sm" onClick={actions.onLens}>
              <Layers aria-hidden strokeWidth={1.75} />
              {labels.answer.lens}
            </button>
            {askBoardButton(false)}
            <button
              type="button"
              className="btn btn-quiet btn-sm btn-icon ml-auto"
              aria-label={labels.answer.copy}
              onClick={() => void copy()}
            >
              <Copy aria-hidden strokeWidth={1.75} />
            </button>
          </div>
          <p className="mt-2 text-caption text-ink-muted">{labels.answer.legal}</p>
        </>
      )}
    </article>
  );
}

function SourceRow({
  citation,
  isBoard,
  labels,
  onCite,
}: {
  citation: Citation;
  isBoard: boolean;
  labels: AskLabels;
  onCite: (n: number) => void;
}) {
  const boardOnly = citation.visibility === "board";
  return (
    <li className="border-t border-line">
      <button
        type="button"
        className={`grid w-full grid-cols-[1.75rem_1fr] gap-x-2 rounded-control py-3 text-left hover:bg-hover/60 ${
          boardOnly ? "row-edge-board -ml-3 pl-3" : ""
        }`}
        onClick={() => onCite(citation.n)}
      >
        <span
          className="cite mt-px ml-0!"
          data-vis={boardOnly ? "board" : undefined}
          data-revoked={citation.revoked ? "" : undefined}
          aria-hidden
        >
          {boardOnly && !citation.revoked ? <LockKeyhole strokeWidth={2} /> : null}
          {citation.n}
        </span>
        {citation.revoked ? (
          <span className="text-sm text-ink-muted">{labels.source.revoked}</span>
        ) : (
          <span className="min-w-0">
            <span className="block text-sm">
              <span className="font-medium">{citation.title}</span>{" "}
              <span className="text-ink-muted">
                {[citation.heading, fill(labels.source.page, { page: citation.page })]
                  .filter(Boolean)
                  .map((part) => ` · ${part}`)
                  .join("")}
              </span>
            </span>
            {citation.quote ? (
              <q
                className={`quote mt-1 line-clamp-2 text-sm ${citation.superseded ? "text-ink-muted" : ""}`}
              >
                {citation.quote}
              </q>
            ) : null}
            {citation.superseded || boardOnly || (isBoard && citation.visibility !== "board") ? (
              <span className="mt-1.5 flex flex-wrap items-center gap-3">
                {citation.superseded ? (
                  <span className="badge badge-neutral">
                    <History aria-hidden strokeWidth={1.75} />
                    {labels.source.superseded}
                  </span>
                ) : null}
                {boardOnly ? (
                  <span className="inline-flex items-center gap-1 text-caption font-medium text-ink">
                    <LockKeyhole aria-hidden className="size-3.5" strokeWidth={1.75} />
                    {labels.source.boardOnly}
                  </span>
                ) : isBoard ? (
                  <span className="text-caption text-ink-muted">
                    {visibilityLabel(labels, citation)}
                  </span>
                ) : null}
              </span>
            ) : null}
          </span>
        )}
      </button>
    </li>
  );
}
