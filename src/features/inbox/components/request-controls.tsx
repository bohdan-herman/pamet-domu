"use client";

import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { startTransition, useOptimistic } from "react";
import { menuItemClass, menuPopupClass } from "@/components/ui/overlay";
import { toast } from "@/components/ui/toaster";
import type { Locale } from "@/i18n/routing";
import {
  REQUEST_CATEGORIES,
  REQUEST_STATUSES,
  type RequestCategory,
  type RequestStatus,
} from "@/lib/inbox";
import { updateRequestAction } from "../actions";
import type { InboxLabels } from "../labels";

const DOT = { open: "bg-accent", answered: "bg-success", closed: "bg-ink-faint" };

/**
 * Category and status of a request in the thread header (board, 04-screens
 * § 11). The change is optimistic and rolls back with a message when the
 * server refuses. `e` (the inbox keys) presses the hidden "close" button.
 */
export function RequestControls({
  locale,
  buildingId,
  requestId,
  status,
  category,
  labels,
}: {
  locale: Locale;
  buildingId: string;
  requestId: string;
  status: RequestStatus;
  category: RequestCategory;
  labels: InboxLabels;
}) {
  const [current, setCurrent] = useOptimistic({ status, category });

  const change = (patch: { status?: RequestStatus; category?: RequestCategory }) =>
    startTransition(async () => {
      setCurrent({ ...current, ...patch });
      const result = await updateRequestAction(locale, { buildingId, requestId, ...patch });
      if (!result.ok) toast(labels.thread.updateFailed);
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Picker
        label={labels.thread.categoryLabel}
        value={current.category}
        options={REQUEST_CATEGORIES.map((c) => ({ value: c, text: labels.category[c] }))}
        onChange={(value) => change({ category: value })}
      />
      <Picker
        label={labels.thread.statusLabel}
        value={current.status}
        dot={DOT[current.status]}
        options={REQUEST_STATUSES.map((s) => ({ value: s, text: labels.status[s] }))}
        onChange={(value) => change({ status: value })}
      />
      <button type="button" hidden data-inbox-close onClick={() => change({ status: "closed" })}>
        {labels.thread.closeRequest}
      </button>
    </div>
  );
}

function Picker<T extends string>({
  label,
  value,
  dot,
  options,
  onChange,
}: {
  label: string;
  value: T;
  dot?: string;
  options: { value: T; text: string }[];
  onChange: (value: T) => void;
}) {
  const text = options.find((o) => o.value === value)?.text ?? value;
  return (
    <Menu.Root>
      <Menu.Trigger className="btn btn-secondary btn-sm" aria-label={`${label}: ${text}`}>
        {dot ? <span aria-hidden className={`size-2 rounded-full ${dot}`} /> : null}
        {text}
        <ChevronDown aria-hidden strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end" className="z-(--z-overlay)">
          <Menu.Popup className={menuPopupClass} aria-label={label}>
            <Menu.RadioGroup value={value} onValueChange={(next: T) => onChange(next)}>
              {options.map((option) => (
                <Menu.RadioItem key={option.value} value={option.value} className={menuItemClass}>
                  <Menu.RadioItemIndicator
                    keepMounted
                    className="mr-2 flex size-4 items-center data-unchecked:invisible"
                  >
                    <Check aria-hidden className="size-4" strokeWidth={1.75} />
                  </Menu.RadioItemIndicator>
                  {option.text}
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
