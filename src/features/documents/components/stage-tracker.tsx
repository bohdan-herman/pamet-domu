"use client";

import { Check, CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isProcessing, STAGES, stageOf, type DocStatus, type StepState } from "@/lib/documents";

export interface StageTrackerLabels {
  /** Six stage names, in STAGES order. */
  stages: string[];
  list: string; // "Kroky zpracování"
  stepOf: string; // "{stage} · krok {n} z 6"
  done: string; // "{stage} dokončeno"
}

export interface TrackedStatus {
  status: DocStatus;
  steps: StepState[];
}

const POLL_MS = 2000;
const ANNOUNCE_GAP_MS = 5000;

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/**
 * Stage tracker (C§18): six segments, polled every 2 s while the document is
 * processed; the page refreshes once it reaches review or fails. Stage
 * changes are announced in a status region, at most one per 5 s.
 */
export function StageTracker({
  statusUrl,
  initial,
  labels,
  compact = false,
}: {
  statusUrl: string;
  initial: TrackedStatus;
  labels: StageTrackerLabels;
  compact?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [announcement, setAnnouncement] = useState("");
  const lastAnnounced = useRef(0);
  const stage = stageOf(state.status, state.steps);

  useEffect(() => {
    if (!isProcessing(state.status)) return;
    let etag: string | null = null;
    let previous = stageOf(state.status, state.steps).current;
    const timer = setInterval(async () => {
      const response = await fetch(statusUrl, {
        headers: etag ? { "If-None-Match": etag } : {},
        cache: "no-store",
      }).catch(() => null);
      if (!response || response.status === 304 || !response.ok) return;
      etag = response.headers.get("etag");
      const next = (await response.json()) as TrackedStatus;
      setState({ status: next.status, steps: next.steps });
      const reached = stageOf(next.status, next.steps).current;
      if (reached > previous && Date.now() - lastAnnounced.current > ANNOUNCE_GAP_MS) {
        lastAnnounced.current = Date.now();
        setAnnouncement(fill(labels.done, { stage: labels.stages[previous] ?? "" }));
      }
      previous = reached;
      if (!isProcessing(next.status)) {
        clearInterval(timer);
        router.refresh();
      }
    }, POLL_MS);
    return () => clearInterval(timer);
    // Polling restarts only when a new document status arrives from the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusUrl, initial.status]);

  const stateOf = (index: number) =>
    stage.failed && index === stage.current
      ? "failed"
      : stage.complete || index < stage.current
        ? "done"
        : index === stage.current
          ? "current"
          : "pending";

  const currentName = labels.stages[stage.current] ?? "";
  return (
    <div className={compact ? "flex flex-col gap-1" : "flex flex-col gap-2"}>
      <ol aria-label={labels.list} className="grid grid-cols-6 gap-1">
        {STAGES.map((name, index) => (
          <li
            key={name}
            aria-current={stateOf(index) === "current" ? "step" : undefined}
            className="flex flex-col gap-1"
          >
            <span className="stage-bar" data-state={stateOf(index)} />
            {compact ? (
              <span className="sr-only">{labels.stages[index]}</span>
            ) : (
              <span
                className={`flex items-center gap-1 text-caption ${
                  stateOf(index) === "current" ? "text-accent-ink" : "text-ink-muted"
                }`}
              >
                {stateOf(index) === "done" ? (
                  <Check aria-hidden className="size-3.5 text-success" strokeWidth={2} />
                ) : null}
                {stateOf(index) === "failed" ? (
                  <CircleAlert aria-hidden className="size-3.5 text-danger" strokeWidth={2} />
                ) : null}
                <span className="max-sm:sr-only">{labels.stages[index]}</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      {compact && !stage.complete ? (
        <p className="text-caption text-ink-muted">
          {fill(labels.stepOf, { stage: currentName, n: stage.current + 1 })}
        </p>
      ) : null}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
