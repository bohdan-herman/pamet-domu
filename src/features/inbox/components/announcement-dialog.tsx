"use client";

import { Megaphone } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";
import type { Locale } from "@/i18n/routing";

type Forms = Record<"one" | "few" | "many" | "other", string>;

export interface AnnouncementFormLabels {
  open: string;
  title: string;
  titleField: string;
  body: string;
  validUntil: string;
  validUntilHint: string;
  preview: string;
  back: string;
  publish: Forms;
  previewNote: string;
  cancel: string;
  close: string;
  published: string;
  titleError: string;
  bodyError: string;
  dateError: string;
  validUntilShown: string;
  /** The trigger on an assistant's draft: "Upravit a zveřejnit". */
  openDraft: string;
  /** The dialog title for a draft: "Návrh oznámení". */
  draftTitle: string;
}

/** An assistant's draft (MCP `draft_announcement`) the board edits and publishes. */
export interface DraftToPublish {
  id: string;
  title: string;
  body: string;
}

export interface AnnouncementDialogProps {
  locale: Locale;
  buildingId: string;
  unitCount: number;
  labels: AnnouncementFormLabels;
  primary?: boolean;
  draft?: DraftToPublish;
}

const load = () => import("./announcement-sheet");
const AnnouncementSheet = lazy(() => load().then((m) => ({ default: m.AnnouncementSheet })));

/** [Nové oznámení] (04-screens § 11, US-15); the sheet loads on the first press. */
export function AnnouncementDialog(props: AnnouncementDialogProps) {
  const { primary = false, draft, labels } = props;
  return (
    <OnDemand
      preload={load}
      overlay={<AnnouncementSheet {...props} />}
      trigger={(trigger) => (
        <button
          type="button"
          className={`btn ${primary ? "btn-primary" : "btn-secondary"} ${draft ? "btn-sm" : ""}`}
          aria-haspopup="dialog"
          {...trigger}
        >
          {draft ? null : <Megaphone aria-hidden strokeWidth={1.75} />}
          {draft ? labels.openDraft : labels.open}
        </button>
      )}
    />
  );
}
