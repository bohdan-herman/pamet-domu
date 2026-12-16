"use client";

import { lazy } from "react";
import { WhenOpened } from "./on-demand";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  /** The cancel button ("Ponechat"). */
  keep: string;
  /** The destructive button. */
  confirm: string;
  /** While the action runs: the button is busy and shows the delayed spinner. */
  pending?: boolean;
  onConfirm: () => void;
}

const ConfirmDialogPopup = lazy(() =>
  import("./confirm-dialog-popup").then((m) => ({ default: m.ConfirmDialogPopup })),
);

/**
 * A destructive confirmation (C§8 alert dialog), opened by state. Base UI's
 * AlertDialog loads when it first opens (on-demand.tsx).
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <WhenOpened open={props.open}>
      <ConfirmDialogPopup {...props} />
    </WhenOpened>
  );
}
