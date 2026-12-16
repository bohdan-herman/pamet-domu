"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { LoaderCircle } from "lucide-react";
import { actionsClass, backdropClass, popupClass } from "./overlay";
import { useDelayedSpinner } from "./submit-button";
import type { ConfirmDialogProps } from "./confirm-dialog";

/** The Base UI half of ConfirmDialog, loaded when it first opens. */
export function ConfirmDialogPopup({
  open,
  onOpenChange,
  title,
  body,
  keep,
  confirm,
  pending = false,
  onConfirm,
}: ConfirmDialogProps) {
  const spinner = useDelayedSpinner(pending);
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdropClass} />
        <AlertDialog.Popup className={popupClass}>
          <AlertDialog.Title className="text-title font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-ink-muted">{body}</AlertDialog.Description>
          <div className={actionsClass}>
            <AlertDialog.Close className="btn btn-secondary">{keep}</AlertDialog.Close>
            <button
              type="button"
              className="btn btn-danger"
              aria-busy={pending || undefined}
              onClick={() => !pending && onConfirm()}
            >
              {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
              {confirm}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
