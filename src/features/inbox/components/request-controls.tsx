"use client";

import { ChevronDown } from "lucide-react";
import { lazy, startTransition, useOptimistic } from "react";
import { OnDemand } from "@/components/ui/on-demand";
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
import type { PickerPopup as PickerPopupModule } from "./picker-popup";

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

export interface PickerProps<T extends string> {
  label: string;
  value: T;
  dot?: string;
  options: { value: T; text: string }[];
  onChange: (value: T) => void;
}

const load = () => import("./picker-popup");
// React.lazy drops the export's type parameter; the component is the same.
const PickerPopup = lazy(() =>
  load().then((m) => ({ default: m.PickerPopup })),
) as unknown as typeof PickerPopupModule;

/** A chip-like menu button; the menu loads on first use (on-demand.tsx). */
function Picker<T extends string>(props: PickerProps<T>) {
  const { label, value, dot, options } = props;
  const text = options.find((o) => o.value === value)?.text ?? value;
  return (
    <OnDemand
      preload={load}
      overlay={<PickerPopup {...props} />}
      trigger={(trigger) => (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={`${label}: ${text}`}
          aria-haspopup="menu"
          aria-expanded={false}
          {...trigger}
        >
          {dot ? <span aria-hidden className={`size-2 rounded-full ${dot}`} /> : null}
          {text}
          <ChevronDown aria-hidden strokeWidth={1.75} />
        </button>
      )}
    />
  );
}
