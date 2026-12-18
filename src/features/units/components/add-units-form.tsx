"use client";

import { CircleAlert } from "lucide-react";
import { useActionState, useRef } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { addUnitsAction } from "../actions";

/**
 * Bulk unit input (04-screens § 14). Line problems arrive one per line of
 * the message and are listed, the first ten and a count of the rest.
 */
export function AddUnitsForm({
  locale,
  buildingId,
  primary,
  labels,
}: {
  locale: string;
  buildingId: string;
  /** The view's primary action while the building has no units. */
  primary: boolean;
  labels: { title: string; label: string; hint: string; submit: string };
}) {
  const [state, action] = useActionState(addUnitsAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  const error = state.status === "error" ? state.fields?.lines : undefined;
  return (
    <form
      ref={form}
      id="add-units"
      action={action}
      noValidate
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <h3 className="text-title font-semibold">{labels.title}</h3>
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
        {error ? (
          <div id="field-lines-error" className="field-error">
            <CircleAlert aria-hidden strokeWidth={1.75} />
            <ul className="flex flex-col gap-0.5">
              {error.split("\n").map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {state.status === "success" ? <FormAlert state={state} locale={locale} /> : null}
      {state.status === "error" && !error ? <FormAlert state={state} locale={locale} /> : null}
      <div>
        {/* keyed: the first units turn the primary button secondary without a colour fade */}
        <SubmitButton
          key={primary ? "primary" : "secondary"}
          variant={primary ? "primary" : "secondary"}
        >
          {labels.submit}
        </SubmitButton>
      </div>
    </form>
  );
}
