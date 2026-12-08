"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { IDLE } from "@/lib/form-state";
import { revokeInviteAction } from "../actions";

export function RevokeInvite({
  locale,
  buildingId,
  inviteId,
  label,
}: {
  locale: string;
  buildingId: string;
  inviteId: string;
  label: string;
}) {
  const [state, action] = useActionState(revokeInviteAction, IDLE);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="buildingId" value={buildingId} />
      <input type="hidden" name="inviteId" value={inviteId} />
      <SubmitButton variant="secondary" className="btn-sm">
        {label}
      </SubmitButton>
      {state.status === "error" ? (
        <p role="alert" className="text-caption text-danger-ink">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
