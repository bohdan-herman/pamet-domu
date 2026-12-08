import { Check, CircleAlert } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import type { FormState } from "@/lib/form-state";
import { typeset } from "@/lib/typeset";

/**
 * The form-level message: errors as role="alert" with what to do next, a
 * success as role="status" (03-components § 9, § 17). Nothing when idle.
 * Messages arrive from server actions as plain strings, so they are
 * typeset here (Czech dashes, review M0 M-1).
 */
export function FormAlert({
  state,
  locale,
}: {
  state: FormState<{ status: "success"; message?: string }>;
  locale: string;
}) {
  const lang: Locale = locale === "en" ? "en" : "cs";
  if (state.status === "error") {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-control bg-danger-subtle px-3 py-2 text-sm text-danger-ink"
      >
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
        <span>{typeset(lang, state.message)}</span>
      </p>
    );
  }
  if (state.status === "success" && state.message) {
    return (
      <p role="status" className="flex items-start gap-2 text-sm text-success-ink">
        <Check aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
        <span>{typeset(lang, state.message)}</span>
      </p>
    );
  }
  return null;
}
