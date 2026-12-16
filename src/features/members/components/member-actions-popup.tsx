"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Menu } from "@base-ui/react/menu";
import { Ellipsis } from "lucide-react";
import { useRef, useState } from "react";
import { Alert } from "@/components/ui/form-alert";
import { usePressOnMount } from "@/components/ui/on-demand";
import {
  actionsClass,
  backdropClass,
  menuItemClass,
  menuPopupClass,
  popupClass,
} from "@/components/ui/overlay";
import { runAction } from "@/components/ui/run-action";
import { revokeMemberAction, setRoleAction } from "../actions";
import type { MemberActionsProps } from "./member-actions";

/**
 * Row actions for one member (04-screens § 14): role change and removal
 * with confirmation. When the member is the last board member, both are
 * disabled and the menu says why; the database refuses it regardless.
 * Loaded on first use, open.
 */
export function MemberActionsPopup({
  locale,
  buildingId,
  membershipId,
  role,
  canLeaveBoard,
  labels,
}: MemberActionsProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  usePressOnMount(trigger);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = { locale, buildingId, membershipId };

  return (
    <div className="flex flex-col items-end gap-1">
      <Menu.Root>
        <Menu.Trigger ref={trigger} className="btn btn-ghost btn-icon" aria-label={labels.actions}>
          <Ellipsis aria-hidden strokeWidth={1.75} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
            <Menu.Popup className={menuPopupClass}>
              <Menu.Item
                className={menuItemClass}
                disabled={!canLeaveBoard}
                onClick={() =>
                  runAction(
                    setRoleAction,
                    { ...fields, role: role === "board" ? "owner" : "board" },
                    {
                      success: role === "board" ? labels.nowOwner : labels.nowBoard,
                      onError: setError,
                    },
                  )
                }
              >
                {role === "board" ? labels.makeOwner : labels.makeBoard}
              </Menu.Item>
              <Menu.Item
                className={menuItemClass}
                disabled={!canLeaveBoard}
                onClick={() => setConfirming(true)}
              >
                {labels.revoke}
              </Menu.Item>
              {!canLeaveBoard ? (
                <p className="max-w-56 px-2.5 py-1.5 text-caption text-ink-muted">
                  {labels.lastBoard}
                </p>
              ) : null}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={backdropClass} />
          <AlertDialog.Popup className={popupClass}>
            <AlertDialog.Title className="text-title font-semibold">
              {labels.revokeTitle}
            </AlertDialog.Title>
            <AlertDialog.Description className="text-ink-muted">
              {labels.revokeBody}
            </AlertDialog.Description>
            <div className={actionsClass}>
              <AlertDialog.Close className="btn btn-secondary">{labels.cancel}</AlertDialog.Close>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  runAction(revokeMemberAction, fields, {
                    success: labels.removed,
                    onError: setError,
                  });
                  setConfirming(false);
                }}
              >
                {labels.revokeConfirm}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
