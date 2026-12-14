"use client";

import { useSyncExternalStore } from "react";
import type { Citation } from "@/lib/ask";

/**
 * The unsent reply of a thread, kept in the tab (04-screens § 11: offline,
 * the text stays) and the "open the next one after sending" choice. Memory
 * is the truth while the page lives; sessionStorage / localStorage carry
 * it across a reload when the browser allows. Read through
 * useSyncExternalStore, so the server render and hydration see nothing.
 */
export interface Kept {
  text: string;
  sources: Citation[];
  aiDrafted: boolean;
  /** The draft as the model wrote it: any difference means a human edited it. */
  draftBase: string;
}

export const EMPTY_REPLY: Kept = { text: "", sources: [], aiDrafted: false, draftBase: "" };

const memory = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const emit = () => listeners.forEach((listener) => listener());

const replyKey = (requestId: string) => `pd:reply:${requestId}`;
const NEXT_KEY = "pd:inbox:open-next";

function read(storage: () => Storage, key: string): string {
  const held = memory.get(key);
  if (held !== undefined) return held;
  try {
    return storage().getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(storage: () => Storage, key: string, value: string) {
  memory.set(key, value);
  try {
    if (value === "") storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Storage full or disabled: the value lives until the page closes.
  }
  emit();
}

const session = () => window.sessionStorage;
const local = () => window.localStorage;

function parse(raw: string): Kept {
  if (raw === "") return EMPTY_REPLY;
  try {
    return { ...EMPTY_REPLY, ...(JSON.parse(raw) as Partial<Kept>) };
  } catch {
    return EMPTY_REPLY;
  }
}

/** The thread's unsent reply and its setter (functional updates read the latest value). */
export function useKeptReply(requestId: string) {
  const key = replyKey(requestId);
  const raw = useSyncExternalStore(
    subscribe,
    () => read(session, key),
    () => "",
  );
  const set = (next: Kept | ((current: Kept) => Kept)) => {
    const value = typeof next === "function" ? next(parse(read(session, key))) : next;
    write(session, key, value.text === "" && !value.aiDrafted ? "" : JSON.stringify(value));
  };
  return [parse(raw), set] as const;
}

export function useOpenNext() {
  const on = useSyncExternalStore(
    subscribe,
    () => read(local, NEXT_KEY) === "on",
    () => false,
  );
  return [on, (value: boolean) => write(local, NEXT_KEY, value ? "on" : "off")] as const;
}
