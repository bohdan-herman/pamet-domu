"use client";

import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/form-alert";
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
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={labels.title}
        body={labels.body}
        keep={labels.keep}
        confirm={labels.confirm}
        pending={pending}
        onConfirm={disconnect}
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
