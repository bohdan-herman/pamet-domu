"use client";

import { Ellipsis } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";
import type { Locale } from "@/i18n/routing";
import type { DeadlineListLabels, DeadlineRow } from "./deadline-list";

export interface BoardPerson {
  userId: string;
  name: string;
}

export interface DeadlineMenuProps {
  locale: Locale;
  buildingId: string;
  row: DeadlineRow;
  people: BoardPerson[];
  labels: DeadlineListLabels;
  onReject: () => void;
}

export const TRIGGER_CLASS = "btn btn-ghost btn-icon btn-sm shrink-0 pointer-coarse:size-11";

export const menuLabel = (labels: DeadlineListLabels, row: DeadlineRow) =>
  labels.menu.replaceAll("{title}", row.title);

const load = () => import("./deadline-menu-popup");
const DeadlineMenuPopup = lazy(() => load().then((m) => ({ default: m.DeadlineMenuPopup })));

/** The deadline row's "⋯" (C§25, board); the menu itself loads on first use. */
export function DeadlineMenu(props: DeadlineMenuProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<DeadlineMenuPopup {...props} />}
      trigger={(trigger) => (
        <button
          type="button"
          className={TRIGGER_CLASS}
          aria-label={menuLabel(props.labels, props.row)}
          aria-haspopup="menu"
          aria-expanded={false}
          {...trigger}
        >
          <Ellipsis aria-hidden strokeWidth={1.75} />
        </button>
      )}
    />
  );
}
