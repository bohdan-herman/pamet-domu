"use client";

import { Plus } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";
import type { Locale } from "@/i18n/routing";
import type { InboxLabels } from "../labels";

export interface NewRequestDialogProps {
  locale: Locale;
  buildingId: string;
  labels: InboxLabels;
  primary?: boolean;
}

const load = () => import("./new-request-sheet");
const NewRequestSheet = lazy(() => load().then((m) => ({ default: m.NewRequestSheet })));

/** [Nový požadavek] (04-screens § 11); the sheet loads on the first press. */
export function NewRequestDialog(props: NewRequestDialogProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<NewRequestSheet {...props} />}
      trigger={(trigger) => (
        <button
          type="button"
          className={`btn ${props.primary === false ? "btn-secondary" : "btn-primary"}`}
          aria-haspopup="dialog"
          {...trigger}
        >
          <Plus aria-hidden strokeWidth={1.75} />
          {props.labels.new.open}
        </button>
      )}
    />
  );
}
