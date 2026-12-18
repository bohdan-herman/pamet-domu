"use client";

import { startTransition } from "react";
import { IDLE, type FormState } from "@/lib/form-state";
import { toast } from "./toaster";

/**
 * Runs a row action (no form) and reports the outcome: a toast on success,
 * the server's message to `onError` otherwise. The toast is sent from the
 * callback, not an effect, because a successful action often removes the
 * row's own controls (a revoked member or invite has none).
 */
export function runAction(
  action: (state: FormState, data: FormData) => Promise<FormState>,
  fields: Record<string, string>,
  outcome: { success: string; onError: (message: string | null) => void },
) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  startTransition(async () => {
    const result = await action(IDLE, data);
    if (result.status === "error") return outcome.onError(result.message);
    outcome.onError(null);
    toast(outcome.success);
  });
}
