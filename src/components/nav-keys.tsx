"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** `g` then a letter (04-screens § 3, C§11; design review M8, m-13). */
export const GO_KEYS: Record<string, { path: string; board?: boolean }> = {
  h: { path: "" },
  a: { path: "/ask" },
  d: { path: "/documents" },
  r: { path: "/review", board: true },
  i: { path: "/inbox" },
  t: { path: "/deadlines" },
  s: { path: "/registers/resolutions" },
};

/** The path a `g` sequence goes to, or null (a key it does not know, or a board page for an owner). */
export function goTarget(base: string, key: string, board: boolean): string | null {
  const target = GO_KEYS[key];
  if (!target || (target.board && !board)) return null;
  return `${base}${target.path}`;
}

/**
 * App-wide keys: `g h` home, `g a` ask, `g d` documents, `g r` review
 * (board), `g i` requests, `g t` deadlines, `g s` resolutions; `u` opens the
 * upload dialog where the page has one. Ignored while typing, with
 * modifiers and over dialogs. Listens in the capture phase so the second
 * key of a `g` sequence never reaches a page's own keys (the inbox's `d`).
 */
export function NavKeys({ base, board }: { base: string; board: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let pending = 0;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return;
      if (pending && Date.now() - pending < 1500) {
        pending = 0;
        const href = goTarget(base, event.key, board);
        if (!href) return;
        event.preventDefault();
        event.stopPropagation();
        router.push(href);
        return;
      }
      pending = 0;
      if (event.key === "g") {
        pending = Date.now();
        event.preventDefault();
        return;
      }
      if (event.key === "u") {
        const upload = document.querySelector<HTMLButtonElement>("[data-upload-trigger]");
        if (!upload) return;
        event.preventDefault();
        upload.click();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [router, base, board]);
  return null;
}
