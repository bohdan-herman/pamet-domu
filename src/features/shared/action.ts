import "server-only";
import { getTranslations } from "next-intl/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { Locale } from "@/i18n/routing";
import type { ActionErrorCode, FieldErrors, FormError } from "@/lib/form-state";
import { AccessError } from "@/server/auth/guards";
import { createLogger } from "@/server/platform/logger";

/** A locale from the client (typed actions too); anything else falls back to Czech. */
export const asLocale = (value: unknown): Locale => z.enum(["cs", "en"]).catch("cs").parse(value);

/** Every form posts its locale. */
export const localeOf = (formData: FormData): Locale => asLocale(formData.get("locale"));

const MESSAGE_KEY: Record<ActionErrorCode, string> = {
  invalid: "invalid",
  unauthenticated: "unauthenticated",
  not_found: "notFound",
  rate_limited: "rateLimited",
  captcha_required: "captchaFailed",
  captcha_failed: "captchaFailed",
  conflict: "invalid",
  internal: "internal",
};

export async function failure(
  locale: Locale,
  code: ActionErrorCode,
  extra: { message?: string; fields?: FieldErrors; values?: Record<string, string> } = {},
): Promise<FormError> {
  const t = await getTranslations({ locale, namespace: "Errors" });
  return {
    status: "error",
    code,
    message: extra.message ?? t(MESSAGE_KEY[code]),
    fields: extra.fields,
    values: extra.values,
  };
}

/**
 * Runs an action body after its input is parsed: access errors become
 * `unauthenticated` / `not_found`, anything unexpected is logged without
 * input and shown as `internal`. Next.js redirects pass through.
 */
export async function guarded<T>(locale: Locale, body: () => Promise<T>): Promise<T | FormError> {
  try {
    return await body();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AccessError) return failure(locale, error.code);
    createLogger().error("action.failed", { error });
    return failure(locale, "internal");
  }
}

/** Field errors from zod issues, with one localised message per field. */
export function fieldErrors(error: z.ZodError, messages: Record<string, string>): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    fields[field] ??= messages[field];
  }
  return fields;
}

/** Only same-site paths inside a locale may be a redirect target. */
export const SafeNext = z
  .string()
  .regex(/^\/(cs|en)(\/[A-Za-z0-9-]+)*$/)
  .optional()
  .catch(undefined);

/** The `{ ok:false, code, message }` shape of a typed (non-form) action. */
export interface ActionFailure {
  ok: false;
  code: ActionErrorCode;
  message: string;
}

/**
 * `guarded` for typed actions: access errors become `not_found` (or
 * `unauthenticated`), anything unexpected `internal`, never a stack trace.
 */
export async function typedGuarded<T>(
  locale: Locale,
  body: () => Promise<T>,
): Promise<T | ActionFailure> {
  try {
    return await body();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AccessError) return typedFailure(locale, error.code);
    createLogger().error("action.failed", { error });
    return typedFailure(locale, "internal");
  }
}

export async function typedFailure(
  locale: Locale,
  code: ActionErrorCode,
  message?: string,
): Promise<ActionFailure> {
  const t = await getTranslations({ locale, namespace: "Errors" });
  return { ok: false, code, message: message ?? t(MESSAGE_KEY[code]) };
}
