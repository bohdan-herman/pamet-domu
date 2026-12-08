"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Menu } from "@base-ui/react/menu";
import { Ellipsis } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { backdropClass, popupClass } from "@/components/ui/overlay";
import { IDLE, type FormState } from "@/lib/form-state";
import { revokeMemberAction, setRoleAction } from "../actions";

export interface MemberActionLabels {
  actions: string;
  makeBoard: string;
  makeOwner: string;
  revoke: string;
  revokeTitle: string;
  revokeBody: string;
  revokeConfirm: string;
  cancel: string;
  lastBoard: string;
}

const itemClass =
  "flex min-h-8 cursor-default items-center rounded-control px-2.5 text-sm text-ink outline-none select-none data-disabled:text-ink-faint data-highlighted:bg-hover pointer-coarse:min-h-11";

function Feedback({ state }: { state: FormState }) {
  if (state.status === "error") {
    return (
      <p role="alert" className="text-caption text-danger-ink">
        {state.message}
      </p>
    );
  }
  return (
    <p role="status" className="sr-only">
      {state.status === "success" ? state.message : ""}
    </p>
  );
}

/**
 * Row actions for one member (04-screens § 14): role change and removal
 * with confirmation. When the member is the last board member, both are
 * disabled and the menu says why; the database refuses it regardless.
 */
export function MemberActions({
  locale,
  buildingId,
  membershipId,
  role,
  canLeaveBoard,
  labels,
}: {
  locale: string;
  buildingId: string;
  membershipId: string;
  role: "board" | "owner";
  canLeaveBoard: boolean;
  labels: MemberActionLabels;
}) {
  const [roleState, changeRole] = useActionState(setRoleAction, IDLE);
  const [revokeState, revoke, revoking] = useActionState(revokeMemberAction, IDLE);
  const [confirming, setConfirming] = useState(false);

  const submit = (dispatch: (data: FormData) => void, fields: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries({ locale, buildingId, membershipId, ...fields }))
      data.set(name, value);
    startTransition(() => dispatch(data));
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Menu.Root>
        <Menu.Trigger className="btn btn-ghost btn-icon" aria-label={labels.actions}>
          <Ellipsis aria-hidden strokeWidth={1.75} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
            <Menu.Popup className="min-w-56 rounded-container border border-line bg-raised p-1 shadow-overlay outline-none">
              <Menu.Item
                className={itemClass}
                disabled={!canLeaveBoard}
                onClick={() => submit(changeRole, { role: role === "board" ? "owner" : "board" })}
              >
                {role === "board" ? labels.makeOwner : labels.makeBoard}
              </Menu.Item>
              <Menu.Item
                className={itemClass}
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
            <div className="flex flex-wrap justify-end gap-3">
              <AlertDialog.Close className="btn btn-secondary">{labels.cancel}</AlertDialog.Close>
              <button
                type="button"
                className="btn btn-danger"
                aria-busy={revoking || undefined}
                onClick={() => {
                  submit(revoke, {});
                  setConfirming(false);
                }}
              >
                {labels.revokeConfirm}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      <Feedback state={roleState} />
      <Feedback state={revokeState} />
    </div>
  );
}
