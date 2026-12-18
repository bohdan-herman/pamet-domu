"use client";

import { useState, type ReactNode } from "react";

/**
 * A long message collapsed to a few lines (04-screens § 11: 12 lines on
 * desktop; the owner's message 4 lines on phones so the draft starts above
 * the fold), with a button to show it all.
 */
export function ClampedText({
  long,
  phoneLines,
  labels,
  children,
}: {
  long: boolean;
  phoneLines: 4 | 12;
  labels: { more: string; less: string };
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!long) return children;
  const clamp = open ? "" : phoneLines === 4 ? "line-clamp-4 lg:line-clamp-12" : "line-clamp-12";
  return (
    <div>
      <div className={clamp}>{children}</div>
      <button
        type="button"
        className="btn btn-quiet btn-sm mt-1 -ml-2.5"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? labels.less : labels.more}
      </button>
    </div>
  );
}
