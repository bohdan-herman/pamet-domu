"use client";

import { lazy } from "react";
import { WhenOpened } from "@/components/ui/on-demand";
import type { Locale } from "@/i18n/routing";
import type { AskLabels } from "../labels";

export interface Escalation {
  questionId: string;
  question: string;
  /** The documents answered it (the note then says so; design review M8, m-7). */
  answered: boolean;
  /** One key per question: a double tap or a retry creates one request. */
  idempotencyKey: string;
}

export interface EscalationDialogProps {
  locale: Locale;
  buildingId: string;
  escalation: Escalation | null;
  labels: AskLabels;
  onClose: () => void;
  onSent: (questionId: string, sent: { requestId: string; at: string }) => void;
}

const EscalationSheet = lazy(() =>
  import("./escalation-sheet").then((m) => ({ default: m.EscalationSheet })),
);

/** "Zeptat se výboru" (04-screens § 13); the sheet loads when it first opens. */
export function EscalationDialog(props: EscalationDialogProps) {
  return (
    <WhenOpened open={props.escalation !== null}>
      <EscalationSheet {...props} />
    </WhenOpened>
  );
}
