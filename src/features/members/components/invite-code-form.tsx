"use client";

import { useActionState, useEffect, useRef } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { enterInviteCodeAction } from "../actions";

/** Set on <html> while a code from the QR link is being read (see invite page). */
const READING = "inviteLink";

/**
 * Code entry (C§2 invite variant). A QR link carries the code in the URL
 * fragment (#K7MP-2QXR-9FTA): it is read here, removed from the address
 * bar and submitted like a typed code, so it never reaches a server log.
 * Meanwhile the page shows "Načítáme pozvánku…" instead of the form
 * (design review M1, m-2). A code that matches no invite comes back as
 * `initial`: the field keeps it and says what is wrong.
 */
export function InviteCodeForm({
  locale,
  labels,
  initial,
}: {
  locale: string;
  labels: { code: string; codeHint: string; submit: string; loading: string };
  initial?: { code: string; error: string };
}) {
  const [state, action] = useActionState(enterInviteCodeAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useFocusFirstInvalid(form, state);

  useEffect(() => {
    const fromLink = decodeURIComponent(window.location.hash.slice(1));
    if (!fromLink || !input.current || !form.current) return;
    document.documentElement.dataset[READING] = "";
    history.replaceState(null, "", window.location.pathname);
    input.current.value = fromLink;
    form.current.requestSubmit();
  }, []);

  useEffect(() => {
    if (state.status === "error") delete document.documentElement.dataset[READING];
  }, [state]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset[READING];
    },
    [],
  );

  const error = state.status === "error" ? state.fields?.code : initial?.error;
  const code = state.status === "error" ? state.values?.code : initial?.code;
  return (
    <>
      <p data-invite-loading role="status" className="hidden text-ink-muted">
        {labels.loading}
      </p>
      <form ref={form} action={action} noValidate data-invite-form className="flex flex-col gap-5">
        <input type="hidden" name="locale" value={locale} />
        <TextField
          ref={input}
          key={code}
          name="code"
          label={labels.code}
          hint={labels.codeHint}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          className="input-code"
          defaultValue={code}
          error={error}
        />
        {state.status === "error" && !state.fields?.code ? (
          <FormAlert state={state} locale={locale} />
        ) : null}
        <SubmitButton className="btn-full">{labels.submit}</SubmitButton>
      </form>
    </>
  );
}
