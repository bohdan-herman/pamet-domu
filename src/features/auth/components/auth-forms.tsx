"use client";

import { useActionState, useRef, useState } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { PasswordInput } from "@/components/ui/password-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { TurnstileWidget } from "@/components/ui/turnstile";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { signIn, signUp, type AuthFormState } from "../actions";

export interface AuthFormLabels {
  name: string;
  nameHint: string;
  email: string;
  password: string;
  passwordHint: string;
  showPassword: string;
  hidePassword: string;
  submit: string;
  turnstile: string;
}

interface AuthFormProps {
  locale: string;
  next?: string;
  labels: AuthFormLabels;
  /** Absent when Turnstile is off (preview until the widget exists). */
  turnstileSiteKey?: string;
  passwordMinLength: number;
}

const fieldError = (state: AuthFormState, field: string) =>
  state.status === "error" ? state.fields?.[field] : undefined;
const kept = (state: AuthFormState, field: string) =>
  state.status === "error" ? state.values?.[field] : undefined;

function Hidden({ locale, next }: { locale: string; next?: string }) {
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
    </>
  );
}

function Password({
  state,
  labels,
  autoComplete,
  hint,
  minLength,
}: {
  state: AuthFormState;
  labels: AuthFormLabels;
  autoComplete: "current-password" | "new-password";
  hint?: string;
  minLength?: number;
}) {
  const error = fieldError(state, "password");
  const describedBy = [hint ? "field-password-hint" : "", error ? "field-password-error" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <TextField
      name="password"
      label={labels.password}
      hint={hint}
      error={error}
      control={
        <PasswordInput
          name="password"
          autoComplete={autoComplete}
          invalid={Boolean(error)}
          describedBy={describedBy || undefined}
          labels={{ show: labels.showPassword, hide: labels.hidePassword }}
          minLength={minLength}
        />
      }
    />
  );
}

export function SignUpForm({
  locale,
  next,
  labels,
  turnstileSiteKey,
  passwordMinLength,
}: AuthFormProps) {
  const [state, action] = useActionState(signUp, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  return (
    <form ref={form} action={action} noValidate className="flex flex-col gap-5">
      <Hidden locale={locale} next={next} />
      <TextField
        name="name"
        defaultValue={kept(state, "name")}
        label={labels.name}
        hint={labels.nameHint}
        autoComplete="name"
        required
        maxLength={80}
        error={fieldError(state, "name")}
      />
      <TextField
        name="email"
        defaultValue={kept(state, "email")}
        type="email"
        label={labels.email}
        autoComplete="email"
        inputMode="email"
        required
        maxLength={254}
        error={fieldError(state, "email")}
      />
      <Password
        state={state}
        labels={labels}
        autoComplete="new-password"
        hint={labels.passwordHint}
        minLength={passwordMinLength}
      />
      {turnstileSiteKey ? (
        <TurnstileWidget
          siteKey={turnstileSiteKey}
          action="sign-up"
          locale={locale}
          label={labels.turnstile}
          resetKey={state}
        />
      ) : null}
      <FormAlert state={state} locale={locale} />
      <SubmitButton className="btn-full">{labels.submit}</SubmitButton>
    </form>
  );
}

export function SignInForm({ locale, next, labels, turnstileSiteKey }: AuthFormProps) {
  const [state, action] = useActionState(signIn, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  // Once the server asks for Turnstile, the widget stays for this visit.
  const [captcha, setCaptcha] = useState(false);
  if (!captcha && state.status === "error" && "captcha" in state) setCaptcha(true);

  return (
    <form ref={form} action={action} noValidate className="flex flex-col gap-5">
      <Hidden locale={locale} next={next} />
      <TextField
        name="email"
        defaultValue={kept(state, "email")}
        type="email"
        label={labels.email}
        autoComplete="email"
        inputMode="email"
        required
        maxLength={254}
        error={fieldError(state, "email")}
      />
      <Password state={state} labels={labels} autoComplete="current-password" />
      {captcha && turnstileSiteKey ? (
        <TurnstileWidget
          siteKey={turnstileSiteKey}
          action="sign-in"
          locale={locale}
          label={labels.turnstile}
          resetKey={state}
        />
      ) : null}
      <FormAlert state={state} locale={locale} />
      <SubmitButton className="btn-full">{labels.submit}</SubmitButton>
    </form>
  );
}
