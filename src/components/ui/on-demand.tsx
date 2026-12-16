"use client";

import { Suspense, useState, useTransition, type ReactNode } from "react";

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
  "aria-busy"?: true;
}

/**
 * A trigger-owning overlay (a row menu, a sheet with its own button). Until
 * the first press, `trigger` renders a plain button that looks and reads
 * like the real one; hovering or focusing it starts the download. The press
 * loads the overlay in a transition, so the button stays where it is (and
 * keeps focus) until `overlay` replaces it, rendered open, with Base UI's
 * own trigger in the same place.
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
  const [pending, startTransition] = useTransition();
  const props: TriggerProps = {
    onClick: () => startTransition(() => setUsed(true)),
    onPointerEnter: () => void preload(),
    onFocus: () => void preload(),
    ...(pending ? { "aria-busy": true } : {}),
  };
  return <Suspense fallback={trigger(props)}>{used ? overlay : trigger(props)}</Suspense>;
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
