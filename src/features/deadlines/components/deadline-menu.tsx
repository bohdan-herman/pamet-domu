"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Menu } from "@base-ui/react/menu";
import { Check, ChevronRight, Ellipsis } from "lucide-react";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Alert } from "@/components/ui/form-alert";
import {
  actionsClass,
  backdropClass,
  menuItemClass,
  menuPopupClass,
  popupClass,
} from "@/components/ui/overlay";
import { toast } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import { assignObligationAction, postponeObligationAction } from "../actions";
import type { DeadlineListLabels, DeadlineRow } from "./deadline-list";

export interface BoardPerson {
  userId: string;
  name: string;
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

/**
 * The deadline row's menu (C§25, board): "Odložit…" opens a date dialog,
 * "Zamítnout" hides the deadline (with undo, by the list), "Přiřadit"
 * picks an active board member or nobody.
 */
export function DeadlineMenu({
  locale,
  buildingId,
  row,
  people,
  labels,
  onReject,
}: {
  locale: Locale;
  buildingId: string;
  row: DeadlineRow;
  people: BoardPerson[];
  labels: DeadlineListLabels;
  onReject: () => void;
}) {
  const [postponing, setPostponing] = useState(false);
  const [, startTransition] = useTransition();

  const assign = (assigneeId: string | null) =>
    startTransition(async () => {
      const result = await assignObligationAction(
        { buildingId, obligationId: row.id, assigneeId },
        locale,
      );
      toast(result.message);
    });

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          className="btn btn-ghost btn-icon btn-sm shrink-0 pointer-coarse:size-11"
          aria-label={fill(labels.menu, { title: row.title })}
        >
          <Ellipsis aria-hidden strokeWidth={1.75} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
            <Menu.Popup className={menuPopupClass}>
              <Menu.Item className={menuItemClass} onClick={() => setPostponing(true)}>
                {labels.postpone}
              </Menu.Item>
              <Menu.Item className={menuItemClass} onClick={onReject}>
                {labels.reject}
              </Menu.Item>
              <Menu.SubmenuRoot>
                <Menu.SubmenuTrigger className={`${menuItemClass} justify-between`}>
                  {labels.assign}
                  <ChevronRight aria-hidden className="size-4" strokeWidth={1.75} />
                </Menu.SubmenuTrigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={4} className="z-(--z-overlay)">
                    <Menu.Popup className={menuPopupClass}>
                      <Menu.RadioGroup
                        value={row.assignee?.id ?? ""}
                        onValueChange={(value: string) => assign(value === "" ? null : value)}
                      >
                        {[{ userId: "", name: labels.assignNobody }, ...people].map((person) => (
                          <Menu.RadioItem
                            key={person.userId}
                            value={person.userId}
                            className={menuItemClass}
                          >
                            <Menu.RadioItemIndicator
                              keepMounted
                              className="mr-2 flex size-4 items-center data-unchecked:invisible"
                            >
                              <Check aria-hidden className="size-4" strokeWidth={1.75} />
                            </Menu.RadioItemIndicator>
                            {person.name}
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.SubmenuRoot>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <AlertDialog.Root open={postponing} onOpenChange={setPostponing}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={backdropClass} />
          <AlertDialog.Popup className={popupClass}>
            {postponing ? (
              <PostponeForm
                locale={locale}
                buildingId={buildingId}
                row={row}
                labels={labels}
                onDone={() => setPostponing(false)}
              />
            ) : null}
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}

function PostponeForm({
  locale,
  buildingId,
  row,
  labels,
  onDone,
}: {
  locale: Locale;
  buildingId: string;
  row: DeadlineRow;
  labels: DeadlineListLabels;
  onDone: () => void;
}) {
  const [dueOn, setDueOn] = useState(row.dueOn);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    startTransition(async () => {
      const result = await postponeObligationAction(
        { buildingId, obligationId: row.id, dueOn },
        locale,
      );
      if (!result.ok) {
        setError(result.message);
        input.current?.focus();
        return;
      }
      toast(result.message);
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <AlertDialog.Title className="text-title font-semibold">
        {labels.postponeTitle}
      </AlertDialog.Title>
      <AlertDialog.Description className="text-sm text-ink-muted">
        {row.title}
      </AlertDialog.Description>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`postpone-${row.id}`} className="field-label">
          {labels.postponeDate}
        </label>
        <input
          ref={input}
          id={`postpone-${row.id}`}
          type="date"
          required
          className="input w-auto"
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className={actionsClass}>
        <AlertDialog.Close className="btn btn-secondary">{labels.cancel}</AlertDialog.Close>
        <button type="submit" className="btn btn-primary" aria-busy={pending || undefined}>
          {labels.postponeSubmit}
        </button>
      </div>
    </form>
  );
}
