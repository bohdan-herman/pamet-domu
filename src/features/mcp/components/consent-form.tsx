"use client";

import { useActionState, useRef } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { FieldError } from "@/components/ui/text-field";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { consentAction } from "../actions";

/** Building choice (required to allow) and the two answers (04-screens § 15). */
export function ConsentForm({
  locale,
  oauthQuery,
  buildings,
  labels,
}: {
  locale: string;
  oauthQuery: string;
  buildings: { id: string; name: string; detail: string }[];
  labels: { building: string; buildingHint: string; allow: string; deny: string };
}) {
  const [state, action] = useActionState(consentAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  const error = state.status === "error" ? state.fields?.buildingId : undefined;
  return (
    <form ref={form} action={action} noValidate className="flex flex-col gap-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="oauthQuery" value={oauthQuery} />
      <fieldset
        className="flex flex-col gap-1"
        aria-describedby={
          error ? "field-buildingId-hint field-buildingId-error" : "field-buildingId-hint"
        }
      >
        <legend className="field-label">{labels.building}</legend>
        <p id="field-buildingId-hint" className="field-hint mb-1">
          {labels.buildingHint}
        </p>
        {buildings.map((b, index) => (
          <label key={b.id} className="flex min-h-(--tap-min) items-center gap-3">
            <input
              type="radio"
              name="buildingId"
              value={b.id}
              defaultChecked={buildings.length === 1}
              aria-invalid={error && index === 0 ? true : undefined}
              className="size-4.5 accent-accent"
            />
            <span className="flex flex-col">
              <span className="text-sm font-medium">{b.name}</span>
              <span className="text-caption text-ink-muted">{b.detail}</span>
            </span>
          </label>
        ))}
        {error ? <FieldError id="field-buildingId-error">{error}</FieldError> : null}
      </fieldset>
      {state.status === "error" && !error ? <FormAlert state={state} locale={locale} /> : null}
      <div className="flex flex-wrap gap-3">
        <SubmitButton name="decision" value="allow">
          {labels.allow}
        </SubmitButton>
        <SubmitButton name="decision" value="deny" variant="secondary">
          {labels.deny}
        </SubmitButton>
      </div>
    </form>
  );
}
