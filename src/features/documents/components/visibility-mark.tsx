import { DoorClosed, LockKeyhole, Users } from "lucide-react";
import type { Visibility } from "@/lib/documents";

const ICON = { board: LockKeyhole, owners: Users, unit: DoorClosed } as const;

/**
 * Visibility mark (02-design-system § 8.1, C§14): icon + text in caption
 * ink-muted; not a badge, not a link. The icon is decoration; the text
 * carries the meaning for screen readers.
 */
export function VisibilityMark({ visibility, label }: { visibility: Visibility; label: string }) {
  const Icon = ICON[visibility];
  return (
    <span className="inline-flex items-center gap-1 text-caption text-ink-muted">
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
      {label}
    </span>
  );
}

/** The row edge class for a visibility (C§6): hatched board, dotted unit, none for owners. */
export const rowEdgeClass = (visibility: Visibility): string =>
  visibility === "board" ? "row-edge-board" : visibility === "unit" ? "row-edge-unit" : "";
