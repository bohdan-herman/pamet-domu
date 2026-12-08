/**
 * What a server action returns to its form (useActionState). One error shape
 * with a message already localised on the server (architecture § 9).
 */
export type ActionErrorCode =
  | "invalid"
  | "unauthenticated"
  | "not_found"
  | "rate_limited"
  | "captcha_required"
  | "captcha_failed"
  | "conflict"
  | "internal";

export type FieldErrors = Partial<Record<string, string>>;

export interface FormError {
  status: "error";
  code: ActionErrorCode;
  message: string;
  fields?: FieldErrors;
  /**
   * What the person typed (never passwords): React resets a form after its
   * action, so inputs take these back as defaultValue (C§2 "keep the input").
   */
  values?: Record<string, string>;
}

/** The non-secret text fields of a submission, for FormError.values. */
export function keepValues(formData: FormData, names: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = formData.get(name);
    if (typeof value === "string") values[name] = value.slice(0, 5000);
  }
  return values;
}

export interface FormSuccess {
  status: "success";
  message: string;
}

export type FormState<Success = FormSuccess> = { status: "idle" } | FormError | Success;

export const IDLE = { status: "idle" } as const;
