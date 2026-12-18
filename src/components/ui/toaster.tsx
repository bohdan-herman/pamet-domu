"use client";

import { Check } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Confirmations after an action (C§9): one sentence in a status region
 * that exists before any toast, 5 s, paused while hovered or focused, never
 * stealing focus; the page itself shows the same change. At most three.
 * Pages that confirm actions render <Toaster /> once and call `toast()`.
 * (Hand-rolled: Base UI's Toast cost more than the members route's JS budget.)
 */
const TIMEOUT_MS = 5000;
/** A toast with an action (Zpět, Zobrazit) stays longer (C§9). */
const ACTION_TIMEOUT_MS = 8000;
const LIMIT = 3;

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface Item {
  id: number;
  title: string;
  action?: ToastAction;
}

let items: Item[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const NONE: Item[] = [];

export function toast(title: string, action?: ToastAction) {
  items = [...items, { id: nextId++, title, ...(action ? { action } : {}) }].slice(-LIMIT);
  emit();
}

function dismiss(id: number) {
  items = items.filter((item) => item.id !== id);
  emit();
}

export function Toaster() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => NONE,
  );
  return (
    <div role="status" className="toast-viewport">
      {list.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}

function Toast({ item }: { item: Item }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => dismiss(item.id), item.action ? ACTION_TIMEOUT_MS : TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [paused, item.id, item.action]);
  return (
    <div
      className="toast"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success-ink" strokeWidth={1.75} />
      <p className="text-sm">{item.title}</p>
      {item.action ? (
        <button
          type="button"
          className="btn btn-quiet btn-sm -my-1 ml-auto shrink-0"
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
    </div>
  );
}
