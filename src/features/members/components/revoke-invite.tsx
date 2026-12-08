"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Menu } from "@base-ui/react/menu";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/form-alert";
import {
  actionsClass,
  backdropClass,
  menuItemClass,
  menuPopupClass,
  popupClass,
} from "@/components/ui/overlay";
import { runAction } from "@/components/ui/run-action";
import { revokeInviteAction } from "../actions";

export interface RevokeInviteLabels {
  /** "Zrušit pozvánku…" */
  revoke: string;
  /** "Akce pozvánky: Jednotka 40" (the phone row menu) */
  actions: string;
  /** The toast: "Pozvánka je zrušená." */
  revoked: string;
  title: string;
  body: string;
  confirm: string;
  keep: string;
}

/**
 * Revoking an invite asks first: the printed code stops working (04-screens
 * § 14, design review M1, m-3). A button in the table, the row's ellipsis
 * menu in the phone list (M-5).
 */
export function RevokeInvite({
  locale,
  buildingId,
  inviteId,
  variant,
  labels,
}: {
  locale: string;
  buildingId: string;
  inviteId: string;
  variant: "button" | "menu";
  labels: RevokeInviteLabels;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    runAction(
      revokeInviteAction,
      { locale, buildingId, inviteId },
      { success: labels.revoked, onError: setError },
    );
    setConfirming(false);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      {variant === "button" ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setConfirming(true)}
        >
          {labels.revoke}
        </button>
      ) : (
        <Menu.Root>
          <Menu.Trigger className="btn btn-ghost btn-icon" aria-label={labels.actions}>
            <Ellipsis aria-hidden strokeWidth={1.75} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
              <Menu.Popup className={menuPopupClass}>
                <Menu.Item className={menuItemClass} onClick={() => setConfirming(true)}>
                  {labels.revoke}
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}

      <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={backdropClass} />
          <AlertDialog.Popup className={popupClass}>
            <AlertDialog.Title className="text-title font-semibold">
              {labels.title}
            </AlertDialog.Title>
            <AlertDialog.Description className="text-ink-muted">
              {labels.body}
            </AlertDialog.Description>
            <div className={actionsClass}>
              <AlertDialog.Close className="btn btn-secondary">{labels.keep}</AlertDialog.Close>
              <button type="button" className="btn btn-danger" onClick={confirm}>
                {labels.confirm}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
