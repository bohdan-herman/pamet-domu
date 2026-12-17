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
/** A source of the draft and whether the request's author may open it (B-2). */
export type DraftSourceRef = Citation & { recipientVisible: boolean };

export interface Kept {
  text: string;
  sources: DraftSourceRef[];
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
    const kept = { ...EMPTY_REPLY, ...(JSON.parse(raw) as Partial<Kept>) };
    // A reply kept by an older build has no flag: assume only owners'
    // documents are visible to the author, so the warning errs on the safe side.
    return {
      ...kept,
      sources: kept.sources.map((s) => ({
        ...s,
        recipientVisible:
          typeof s.recipientVisible === "boolean" ? s.recipientVisible : s.visibility === "owners",
      })),
    };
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
