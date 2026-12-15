"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/form-alert";
import { actionsClass, backdropClass, popupClass } from "@/components/ui/overlay";
import { useDelayedSpinner } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toaster";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import { disconnectAction } from "../actions";

export interface DisconnectLabels {
  /** "Odpojit" */
  disconnect: string;
  /** "Odpojit: Claude · Dům U Tří lip" (accessible name of the row button) */
  disconnectNamed: string;
  /** "Odpojit Claude?" */
  title: string;
  /** "Přestane mít přístup okamžitě." */
  body: string;
  confirm: string;
  keep: string;
}

/**
 * [Odpojit] with a confirmation (04-screens § 15): the assistant loses
 * access at once. The toast is sent from the callback because the row
 * disappears with the refresh.
 */
export function DisconnectButton({
  locale,
  connectionId,
  labels,
}: {
  locale: string;
  connectionId: string;
  labels: DisconnectLabels;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const spinner = useDelayedSpinner(pending);
  usePageshowReset(() => setConfirming(false));

  const disconnect = () =>
    startTransition(async () => {
      const result = await disconnectAction(locale, { connectionId });
      setConfirming(false);
      if (!result.ok) return setError(result.message);
      setError(null);
      toast(result.message);
    });

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-label={labels.disconnectNamed}
        onClick={() => setConfirming(true)}
      >
        {labels.disconnect}
      </button>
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
              <button
                type="button"
                className="btn btn-danger"
                aria-busy={pending || undefined}
                onClick={() => !pending && disconnect()}
              >
                {spinner ? (
                  <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} />
                ) : null}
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
