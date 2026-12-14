"use client";

import { Plus } from "lucide-react";
import { useActionState } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { IDLE } from "@/lib/form-state";
import { createObligationAction } from "../actions";

export interface AddDeadlineLabels {
  add: string;
  title: string;
  date: string;
  visibility: string;
  board: string;
  owners: string;
  submit: string;
}

/** "Přidat termín ručně" (04-screens § 10): title, date, who sees it. */
export function AddDeadline({
  locale,
  buildingId,
  labels,
}: {
  locale: string;
  buildingId: string;
  labels: AddDeadlineLabels;
}) {
  const [state, action] = useActionState(createObligationAction, IDLE);
  const values = state.status === "error" ? state.values : undefined;
  const fields = state.status === "error" ? state.fields : undefined;
  return (
    <details className="rounded-control border border-line px-3 py-2">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <Plus aria-hidden className="size-4" strokeWidth={1.75} />
        {labels.add}
      </summary>
      <form action={action} className="mt-3 flex flex-col gap-4 pb-2" noValidate>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="buildingId" value={buildingId} />
        <TextField
          name="title"
          label={labels.title}
          maxLength={200}
          required
          defaultValue={values?.title}
          error={fields?.title}
        />
        <TextField
          name="dueOn"
          type="date"
          label={labels.date}
          required
          defaultValue={values?.dueOn}
          error={fields?.dueOn}
          className="w-48"
        />
        <fieldset className="flex flex-col gap-1.5">
          <legend className="field-label">{labels.visibility}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="visibility"
              value="board"
              defaultChecked={values?.visibility !== "owners"}
            />
            {labels.board}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="visibility"
              value="owners"
              defaultChecked={values?.visibility === "owners"}
            />
            {labels.owners}
          </label>
        </fieldset>
        <FormAlert state={state} locale={locale} />
        <div>
          <SubmitButton>{labels.submit}</SubmitButton>
        </div>
      </form>
    </details>
  );
}
