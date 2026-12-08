"use client";

import { useEffect } from "react";

/**
 * Drops `?joined=1` from the address bar once the welcome line has rendered,
 * so a reload or a bookmark does not welcome again (design review M1, m-7).
 * history.replaceState keeps the server-rendered line on screen.
 */
export function ClearJoined() {
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return null;
}
