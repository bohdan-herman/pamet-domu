"use client";

import { Upload } from "lucide-react";
import { lazy } from "react";
import { OnDemand } from "@/components/ui/on-demand";
import type { Locale } from "@/i18n/routing";

export interface UploadLabels {
  trigger: string;
  title: string;
  zone: string;
  dropHere: string;
  limits: string;
  notPdf: string;
  tooLarge: string; // "{size}"
  fileRequired: string;
  audience: string;
  visBoard: string;
  visBoardHint: string;
  visOwners: string;
  visOwnersHint: string;
  visUnit: string;
  visUnitHint: string;
  unit: string;
  unitChoose: string;
  visibilityRequired: string;
  unitRequired: string;
  publishLater: string;
  submit: string;
  cancel: string;
  close: string;
  preparing: string;
  progress: string; // "{loaded} z {total} MB"
  progressLabel: string;
  open: string;
  interrupted: string;
  retry: string;
  done: string;
}

export interface UploadDocumentProps {
  locale: Locale;
  buildingId: string;
  units: { id: string; label: string }[];
  labels: UploadLabels;
  variant?: "primary" | "secondary";
}

const load = () => import("./upload-document-sheet");
const UploadDocumentSheet = lazy(() => load().then((m) => ({ default: m.UploadDocumentSheet })));

/** [Nahrát dokument] (04-screens § 7); the sheet loads on the first press. */
export function UploadDocument(props: UploadDocumentProps) {
  return (
    <OnDemand
      preload={load}
      overlay={<UploadDocumentSheet {...props} />}
      trigger={(trigger) => (
        <button
          type="button"
          className={`btn btn-${props.variant ?? "primary"}`}
          aria-haspopup="dialog"
          aria-keyshortcuts="u"
          data-upload-trigger
          {...trigger}
        >
          <Upload aria-hidden strokeWidth={1.75} />
          {props.labels.trigger}
        </button>
      )}
    />
  );
}
