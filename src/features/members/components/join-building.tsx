"use client";

import { useActionState } from "react";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { IDLE } from "@/lib/form-state";
import { redeemInviteAction } from "../actions";

/** One explicit click joins: the code itself stays in the HttpOnly cookie. */
export function JoinBuilding({ locale, label }: { locale: string; label: string }) {
  const [state, action] = useActionState(redeemInviteAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="locale" value={locale} />
      <FormAlert state={state} locale={locale} />
      <SubmitButton className="btn-full">{label}</SubmitButton>
    </form>
  );
}
