"use client";

import { useActionState, useRef } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { IDLE } from "@/lib/form-state";
import { createBuildingAction } from "../actions";

export function CreateBuildingForm({
  locale,
  labels,
}: {
  locale: string;
  labels: Record<
    "name" | "nameHint" | "street" | "city" | "postalCode" | "optional" | "submit",
    string
  >;
}) {
  const [state, action] = useActionState(createBuildingAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(form, state);
  const error = (field: string) => (state.status === "error" ? state.fields?.[field] : undefined);
  const kept = (field: string) => (state.status === "error" ? state.values?.[field] : undefined);
  const optional = (label: string) => (
    <>
      {label} <span className="font-normal text-ink-muted">({labels.optional})</span>
    </>
  );
  return (
    <form ref={form} action={action} noValidate className="flex max-w-md flex-col gap-5">
      <input type="hidden" name="locale" value={locale} />
      <TextField
        name="name"
        label={labels.name}
        hint={labels.nameHint}
        required
        maxLength={120}
        autoComplete="off"
        defaultValue={kept("name")}
        error={error("name")}
      />
      <TextField
        name="street"
        label={optional(labels.street)}
        maxLength={120}
        autoComplete="street-address"
        defaultValue={kept("street")}
        error={error("street")}
      />
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <TextField
          name="city"
          label={optional(labels.city)}
          maxLength={80}
          autoComplete="address-level2"
          defaultValue={kept("city")}
          error={error("city")}
        />
        <TextField
          name="postalCode"
          label={optional(labels.postalCode)}
          maxLength={7}
          inputMode="numeric"
          autoComplete="postal-code"
          defaultValue={kept("postalCode")}
          error={error("postalCode")}
        />
      </div>
      <FormAlert state={state} locale={locale} />
      <div>
        <SubmitButton>{labels.submit}</SubmitButton>
      </div>
    </form>
  );
}
