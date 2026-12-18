"use client";

import { lazy, type RefObject } from "react";
import { WhenOpened } from "@/components/ui/on-demand";

export interface SendConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The send button the popover points at. */
  anchor: RefObject<HTMLButtonElement | null>;
  title: string;
  body: string;
  edit: string;
  send: string;
  onEdit: () => void;
  onSend: () => void;
}

const SendConfirmPopup = lazy(() =>
  import("./send-confirm-popup").then((m) => ({ default: m.SendConfirmPopup })),
);

/**
 * "Odeslat návrh beze změn?" above the send button (C§24); Base UI's
 * Popover loads when it first opens (on-demand.tsx).
 */
export function SendConfirm(props: SendConfirmProps) {
  return (
    <WhenOpened open={props.open}>
      <SendConfirmPopup {...props} />
    </WhenOpened>
  );
}
