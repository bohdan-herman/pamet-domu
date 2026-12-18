"use client";

import { useActionState, useRef, type ReactNode } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { FieldError } from "@/components/ui/text-field";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { consentAction } from "../actions";

/**
 * Building choice (required to allow), the permissions (reading is always
 * part of the grant; creating requests is the member's choice, offered
 * only when the client asked for it) and the two answers (04-screens § 15).
 */
export function ConsentForm({
  locale,
  oauthQuery,
  buildings,
  asksWrite,
  labels,
}: {
  locale: string;
  oauthQuery: string;
  buildings: { id: string; name: string; detail: string }[];
  asksWrite: boolean;
  labels: {
    building: string;
    buildingHint: string;
    permissions: string;
    scopeRead: ReactNode;
    scopeReadRequired: string;
    scopeWrite: ReactNode;
    scopeWriteHint: ReactNode;
    allow: string;
    deny: string;
  };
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
      <fieldset className="flex flex-col gap-1">
        <legend className="field-label mb-1">{labels.permissions}</legend>
        <label className="flex min-h-(--tap-min) items-start gap-3 py-2">
          <input
            type="checkbox"
            defaultChecked
            disabled
            aria-describedby="consent-read-required"
            className="mt-0.5 size-4.5 accent-accent"
          />
          <span className="flex flex-col">
            <span className="text-sm">{labels.scopeRead}</span>
            <span id="consent-read-required" className="text-caption text-ink-muted">
              {labels.scopeReadRequired}
            </span>
          </span>
        </label>
        {asksWrite ? (
          <label className="flex min-h-(--tap-min) items-start gap-3 py-2">
            <input
              type="checkbox"
              name="write"
              aria-describedby="consent-write-hint"
              className="mt-0.5 size-4.5 accent-accent"
            />
            <span className="flex flex-col">
              <span className="text-sm">{labels.scopeWrite}</span>
              <span id="consent-write-hint" className="text-caption text-ink-muted">
                {labels.scopeWriteHint}
              </span>
            </span>
          </label>
        ) : null}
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
