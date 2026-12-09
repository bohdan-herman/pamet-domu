"use client";

import { ArrowUp } from "lucide-react";
import { useRef, type RefObject } from "react";
import { QUESTION_MAX } from "@/lib/ask";
import { fill, type AskLabels } from "../labels";

const COUNTER_FROM = 1_800;
const METER_SEGMENTS_MAX = 10;

/**
 * The composer (C§22.1): auto-growing text area (1–6 lines), send button,
 * the scope line and the allowance meter. Enter sends on a desktop,
 * Shift+Enter is a new line; on touch screens Enter is a new line and the
 * button sends. The counter appears from 1,800 characters.
 */
export function Composer({
  value,
  onChange,
  onSend,
  disabled,
  offline,
  isBoard,
  allowance,
  inputRef,
  labels,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  offline: boolean;
  isBoard: boolean;
  allowance: { left: number; total: number };
  inputRef: RefObject<HTMLTextAreaElement | null>;
  labels: AskLabels;
}) {
  const form = useRef<HTMLFormElement>(null);
  const segments = Math.min(allowance.total, METER_SEGMENTS_MAX);
  const filled = allowance.total > 0 ? Math.ceil((allowance.left / allowance.total) * segments) : 0;
  const low = allowance.left <= 2;
  const blocked = disabled || offline || value.trim() === "";

  return (
    <div>
      <form
        ref={form}
        className="flex items-end gap-2 rounded-container border border-line-strong bg-raised p-1.5 pl-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked) onSend();
        }}
      >
        <label htmlFor="ask-question" className="sr-only">
          {labels.composer.label}
        </label>
        <textarea
          id="ask-question"
          ref={inputRef}
          rows={1}
          maxLength={QUESTION_MAX}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            const touch = window.matchMedia("(pointer: coarse)").matches;
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !touch &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              form.current?.requestSubmit();
            }
          }}
          disabled={offline}
          placeholder={labels.composer.placeholder}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-base field-sizing-content outline-none placeholder:text-ink-muted pointer-coarse:min-h-11 pointer-coarse:py-2.5"
        />
        <button
          type="submit"
          className="btn btn-primary btn-icon"
          aria-label={labels.composer.send}
          disabled={blocked}
        >
          <ArrowUp aria-hidden className="size-5!" strokeWidth={1.75} />
        </button>
      </form>
      <div className="mt-1.5 flex justify-between gap-3 px-1 text-caption text-ink-muted">
        {offline ? (
          <span role="status">{labels.composer.offline}</span>
        ) : value.length >= COUNTER_FROM ? (
          <span aria-live="polite">{fill(labels.composer.counter, { count: value.length })}</span>
        ) : (
          <span className="hidden sm:inline">
            {isBoard ? labels.composer.scopeBoard : labels.composer.scopeOwner}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <span className="flex gap-0.5" aria-hidden>
            {Array.from({ length: segments }, (_, i) => (
              <span
                key={i}
                className={`h-1.5 w-3 rounded-full ${
                  i < filled ? (low ? "bg-warning" : "bg-ink-muted") : "bg-line"
                }`}
              />
            ))}
          </span>
          <span className={low ? "text-warning-ink" : undefined}>
            <span className="sr-only">{labels.meter.label}: </span>
            {fill(labels.meter.left, allowance)}
          </span>
        </span>
      </div>
    </div>
  );
}
