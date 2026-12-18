"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `reset` when the page comes back from the back/forward cache
 * (`pageshow` with `persisted`): a spinner or a "sending" state frozen in
 * the snapshot would otherwise stay on screen with nothing behind it.
 */
export function usePageshowReset(reset: () => void) {
  const latest = useRef(reset);
  useEffect(() => {
    latest.current = reset;
  });
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) latest.current();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
}
