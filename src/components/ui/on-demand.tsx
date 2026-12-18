"use client";

import { Suspense, useCallback, useRef, useState, type ReactNode } from "react";

/*
 * Base UI's Menu and Popover (with floating-ui, ≈ 29 KB gzip) and its
 * Dialog and AlertDialog (≈ 24 KB) load when someone first opens them, not
 * with the page: on most pages nobody opens a menu or a dialog, and the
 * per-route budgets (tests/e2e/budgets.spec.ts, docs/perf.md § M8) leave
 * no room for them in the initial JavaScript.
 */

export interface TriggerProps {
  onClick: () => void;
  onPointerEnter: () => void;
  onFocus: () => void;
}

/**
 * A trigger-owning overlay (a row menu, a sheet with its own button). Until
 * the first press, `trigger` renders a plain button that looks and reads
 * like the real one; hovering or focusing it starts the download. The press
 * renders `overlay` (a copy of the button stands in while it loads), whose
 * Base UI trigger takes the button's place and is pressed once
 * (usePressOnMount), so the overlay opens and takes focus as it would have.
 * No Suspense boundary wraps the plain button: it hydrates with the page,
 * so a press right after load is not lost to a boundary still hydrating.
 */
export function OnDemand({
  trigger,
  overlay,
  preload,
}: {
  trigger: (props: TriggerProps) => ReactNode;
  overlay: ReactNode;
  preload: () => unknown;
}) {
  const [used, setUsed] = useState(false);
  const props: TriggerProps = {
    onClick: () => setUsed(true),
    onPointerEnter: () => void preload(),
    onFocus: () => void preload(),
  };
  if (!used) return trigger(props);
  return <Suspense fallback={trigger(props)}>{overlay}</Suspense>;
}

/**
 * A controlled overlay (a confirmation opened by state elsewhere): nothing
 * is loaded or rendered until `open` first turns true; after that it stays
 * mounted, so closing still animates.
 */
export function WhenOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? <Suspense fallback={null}>{children}</Suspense> : null;
}

/**
 * In an on-demand overlay, the ref for its Base UI trigger: presses it once,
 * on the first frame it is in the document, so the overlay opens exactly as
 * if the person had pressed it (a menu highlights its first item, a dialog
 * takes focus and returns it to the trigger). Mounting with `defaultOpen`
 * instead lost to the press that loaded it on touch screens (the menu
 * closed again at once), and a press from an effect sometimes found no
 * element yet.
 */
export function usePressOnMount(): (element: HTMLElement | null) => void {
  const pressed = useRef(false);
  return useCallback((element: HTMLElement | null) => {
    if (!element || pressed.current) return;
    requestAnimationFrame(() => {
      if (pressed.current || !element.isConnected) return;
      pressed.current = true;
      element.click();
    });
  }, []);
}
