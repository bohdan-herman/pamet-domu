"use client";

import { Popover } from "@base-ui/react/popover";
import type { SendConfirmProps } from "./send-confirm";

/** The Base UI half of SendConfirm, loaded when it first opens. */
export function SendConfirmPopup({
  open,
  onOpenChange,
  anchor,
  title,
  body,
  edit,
  send,
  onEdit,
  onSend,
}: SendConfirmProps) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="top"
          align="end"
          sideOffset={8}
          className="z-(--z-overlay)"
        >
          <Popover.Popup className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-container border border-line bg-raised p-4 shadow-overlay outline-none">
            <Popover.Title className="text-sm font-semibold">{title}</Popover.Title>
            <Popover.Description className="text-sm text-ink-muted">{body}</Popover.Description>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>
                {edit}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={onSend}>
                {send}
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
