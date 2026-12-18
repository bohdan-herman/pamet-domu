"use client";

import { useEffect } from "react";
import type { Locale } from "@/i18n/routing";
import { markReadAction } from "../actions";

const IN_VIEW_MS = 2_000;
const RETRY_MS = 5_000;

/**
 * Clears the unread dot once the thread was 2 s in view (04-screens § 11:
 * not on hover). A failed update is retried once, silently; the dot stays
 * until it succeeds.
 */
export function MarkRead({
  locale,
  buildingId,
  requestId,
}: {
  locale: Locale;
  buildingId: string;
  requestId: string;
}) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const mark = async (retry: boolean) => {
      const result = await markReadAction(locale, { buildingId, requestId });
      if (result.ok) done = true;
      else if (retry) timer = setTimeout(() => void mark(false), RETRY_MS);
    };
    const arm = () => {
      clearTimeout(timer);
      if (!done && document.visibilityState === "visible") {
        timer = setTimeout(() => void mark(true), IN_VIEW_MS);
      }
    };
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [locale, buildingId, requestId]);
  return null;
}
