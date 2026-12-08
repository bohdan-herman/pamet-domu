"use client";

import { useActionState } from "react";
import { FieldError } from "@/components/ui/text-field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { IDLE } from "@/lib/form-state";
import { addUnitsAction } from "../actions";

export function AddUnitsForm({
  locale,
  buildingId,
  labels,
}: {
  locale: string;
  buildingId: string;
  labels: { title: string; label: string; hint: string; submit: string };
}) {
  const [state, action] = useActionState(addUnitsAction, IDLE);
  const error = state.status === "error" ? state.fields?.lines : undefined;
  return (
    <form action={action} noValidate className="flex flex-col gap-3">
      <h2 className="text-title font-semibold">{labels.title}</h2>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="buildingId" value={buildingId} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="field-lines" className="field-label">
          {labels.label}
        </label>
        <p id="field-lines-hint" className="field-hint">
          {labels.hint}
        </p>
        <textarea
          id="field-lines"
          name="lines"
          rows={6}
          required
          spellCheck={false}
          defaultValue={state.status === "error" ? state.values?.lines : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "field-lines-hint field-lines-error" : "field-lines-hint"}
          className="input"
        />
        {error ? <FieldError id="field-lines-error">{error}</FieldError> : null}
      </div>
      {state.status === "success" ? <FormAlert state={state} locale={locale} /> : null}
      {state.status === "error" && !error ? <FormAlert state={state} locale={locale} /> : null}
      <div>
        <SubmitButton variant="secondary">{labels.submit}</SubmitButton>
      </div>
    </form>
  );
}
