import { Check, CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/routing";
import type { FormState } from "@/lib/form-state";
import { typeset } from "@/lib/typeset";

const TONE = {
  danger: {
    role: "alert",
    icon: CircleAlert,
    className: "rounded-control bg-danger-subtle px-3 py-2 text-danger-ink",
  },
  // A step to take, not a failure (design review M1, m-11).
  info: {
    role: "status",
    icon: Info,
    className: "rounded-control border border-line bg-surface px-3 py-2 text-ink",
  },
  success: { role: "status", icon: Check, className: "text-success-ink" },
} as const;

/** One message line with its icon (C§17): danger is an alert, the others are status. */
export function Alert({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  const { role, icon: Icon, className } = TONE[tone];
  return (
    <p role={role} className={`flex items-start gap-2 text-sm ${className}`}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <span>{children}</span>
    </p>
  );
}

/**
 * The form-level message: errors as role="alert" with what to do next, a
 * success as role="status" (03-components § 9, § 17). Nothing when idle.
 * Messages arrive from server actions as plain strings, so they are
 * typeset here (Czech dashes, review M0 M-1). Being asked for Turnstile is
 * a step, so it is shown as information.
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
      <Alert tone={state.code === "captcha_required" ? "info" : "danger"}>
        {typeset(lang, state.message)}
      </Alert>
    );
  }
  if (state.status === "success" && state.message) {
    return <Alert tone="success">{typeset(lang, state.message)}</Alert>;
  }
  return null;
}
