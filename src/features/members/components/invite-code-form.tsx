"use client";

import { useActionState, useEffect, useRef } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { IDLE } from "@/lib/form-state";
import { enterInviteCodeAction } from "../actions";

/**
 * Code entry (C§2 invite variant). A QR link carries the code in the URL
 * fragment (#K7MP-2QXR-9FTA): it is read here, removed from the address
 * bar and submitted like a typed code, so it never reaches a server log.
 */
export function InviteCodeForm({
  locale,
  labels,
}: {
  locale: string;
  labels: { code: string; codeHint: string; submit: string };
}) {
  const [state, action] = useActionState(enterInviteCodeAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fromLink = decodeURIComponent(window.location.hash.slice(1));
    if (!fromLink || !input.current || !form.current) return;
    history.replaceState(null, "", window.location.pathname);
    input.current.value = fromLink;
    form.current.requestSubmit();
  }, []);

  return (
    <form ref={form} action={action} noValidate className="flex flex-col gap-5">
      <input type="hidden" name="locale" value={locale} />
      <TextField
        ref={input}
        name="code"
        label={labels.code}
        hint={labels.codeHint}
        autoComplete="one-time-code"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={20}
        required
        className="input-code"
        defaultValue={state.status === "error" ? state.values?.code : undefined}
        error={state.status === "error" ? state.fields?.code : undefined}
      />
      <FormAlert state={state} locale={locale} />
      <SubmitButton className="btn-full">{labels.submit}</SubmitButton>
    </form>
  );
}
