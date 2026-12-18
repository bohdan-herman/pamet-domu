"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * The inbox's keyboard path (04-screens § 11): j/k next and previous
 * request, `r` focus the reply, `d` draft with AI, `e` close the request
 * (board), Esc back to the list. Enter opens the focused row (it is a
 * link). Keys are ignored while typing and with modifiers; ⌘↵ belongs to
 * the composer.
 */
export function InboxKeys({ listHref, currentId }: { listHref: string; currentId: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (typing(event.target)) return;
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return;
      const rows = [...document.querySelectorAll<HTMLAnchorElement>("a[data-request-row]")];
      const at = rows.findIndex(
        (row) => row === document.activeElement || row.dataset.requestRow === currentId,
      );
      const go = (step: number) => {
        const target = rows[Math.min(Math.max(at + step, 0), rows.length - 1)];
        if (!target) return;
        event.preventDefault();
        target.focus();
        if (currentId) router.push(target.href);
      };
      switch (event.key) {
        case "j":
          return go(1);
        case "k":
          return go(at < 0 ? 1 : -1);
        case "r":
          event.preventDefault();
          return document.getElementById("reply-text")?.focus();
        case "d":
          return document.querySelector<HTMLButtonElement>("[data-inbox-draft]")?.click();
        case "e":
          return document.querySelector<HTMLButtonElement>("[data-inbox-close]")?.click();
        case "Escape":
          if (currentId) router.push(listHref);
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, listHref, currentId]);
  return null;
}
