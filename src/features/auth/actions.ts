"use server";

import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { keepValues, type FormError, type FormState } from "@/lib/form-state";
import { getAuth } from "@/server/auth/session";
import { turnstileConfig, getEnv } from "@/server/platform/env";
import { sha256Hex } from "@/server/platform/crypto";
import { clientIp, withinLimit } from "@/server/platform/ratelimit";
import { verifyTurnstile } from "@/server/platform/turnstile";
import { failure, fieldErrors, guarded, localeOf, SafeNext } from "@/features/shared/action";
import { SignInInput, SignUpInput } from "./schemas";

/** The sign-in form also learns whether to show Turnstile from now on. */
export type AuthFormState = FormState<never> | (FormError & { captcha: true });

const apiErrorCode = (error: unknown): string | undefined =>
  (error as { body?: { code?: unknown } } | null)?.body?.code as string | undefined;

export async function signUp(_: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = await signUpInner(formData);
  return result.status === "error"
    ? { ...result, values: keepValues(formData, ["name", "email"]) }
    : result;
}

async function signUpInner(formData: FormData): Promise<AuthFormState> {
  const locale = localeOf(formData);
  const next = SafeNext.parse(formData.get("next"));
  const t = await getTranslations({ locale, namespace: "Errors" });
  const input = SignUpInput.safeParse(Object.fromEntries(formData));
  if (!input.success) {
    return failure(locale, "invalid", {
      fields: fieldErrors(input.error, {
        name: t("nameRequired"),
        email: t("emailFormat"),
        password: t("passwordLength"),
      }),
    });
  }

  const result = await guarded(locale, async () => {
    const env = getEnv();
    const requestHeaders = await headers();
    const ip = clientIp(requestHeaders);
    if (!(await withinLimit(env.RL_AUTH, `auth:${ip}`))) return failure(locale, "rate_limited");
    const human = await verifyTurnstile(turnstileConfig(env), {
      token: input.data.turnstileToken,
      action: "sign-up",
      remoteIp: ip,
    });
    if (!human) return failure(locale, "captcha_failed");

    const { name, email, password } = input.data;
    try {
      await getAuth().api.signUpEmail({ body: { name, email, password }, headers: requestHeaders });
    } catch (error) {
      if (apiErrorCode(error)?.startsWith("USER_ALREADY_EXISTS")) {
        // Enumeration through sign-up is accepted: RL_AUTH and Turnstile cap
        // it, and an account sees nothing without an invite (threat model § 7).
        return failure(locale, "conflict", {
          message: t("emailTaken"),
          fields: { email: t("emailTaken") },
        });
      }
      throw error;
    }
    return null;
  });
  if (result) return result;
  redirect(next ?? `/${locale}/b`);
}

export async function signIn(_: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = await signInInner(formData);
  return result.status === "error"
    ? { ...result, values: keepValues(formData, ["email"]) }
    : result;
}

async function signInInner(formData: FormData): Promise<AuthFormState> {
  const locale = localeOf(formData);
  const next = SafeNext.parse(formData.get("next"));
  const t = await getTranslations({ locale, namespace: "Errors" });
  const input = SignInInput.safeParse(Object.fromEntries(formData));
  if (!input.success) {
    return failure(locale, "invalid", {
      fields: fieldErrors(input.error, {
        email: t("emailFormat"),
        password: t("passwordRequired"),
      }),
    });
  }

  const result = await guarded(locale, async (): Promise<AuthFormState | null> => {
    const env = getEnv();
    const requestHeaders = await headers();
    const ip = clientIp(requestHeaders);
    if (!(await withinLimit(env.RL_AUTH, `auth:${ip}`))) return failure(locale, "rate_limited");

    // Turnstile after three attempts per account and minute (04-screens § 2):
    // a token is checked when sent; without one, RL_SIGNIN decides. With
    // Turnstile off (preview) RL_SIGNIN still caps every account at three
    // attempts a minute, so guessing cannot spread over many IPs
    // (security review L7).
    const turnstile = turnstileConfig(env);
    const { email, password, turnstileToken } = input.data;
    if (turnstile.mode === "enforce" && turnstileToken) {
      const human = await verifyTurnstile(turnstile, {
        token: turnstileToken,
        action: "sign-in",
        remoteIp: ip,
      });
      if (!human) return { ...(await failure(locale, "captcha_failed")), captcha: true };
    } else if (!(await withinLimit(env.RL_SIGNIN, `signin:${await sha256Hex(email)}`))) {
      if (turnstile.mode === "off") return failure(locale, "rate_limited");
      const auth = await getTranslations({ locale, namespace: "Auth" });
      const message = auth("captchaRequired");
      return { ...(await failure(locale, "captcha_required", { message })), captcha: true };
    }

    try {
      await getAuth().api.signInEmail({ body: { email, password }, headers: requestHeaders });
    } catch (error) {
      if (apiErrorCode(error) === "INVALID_EMAIL_OR_PASSWORD") {
        return failure(locale, "invalid", { message: t("invalidCredentials") });
      }
      throw error;
    }
    return null;
  });
  if (result) return result;
  redirect(next ?? `/${locale}/b`);
}

export async function signOut(formData: FormData): Promise<void> {
  const locale = localeOf(formData);
  const next = SafeNext.parse(formData.get("next"));
  const requestHeaders = await headers();
  // Deletes the session row and clears the cookie (ASVS V7.4.1).
  await getAuth().api.signOut({ headers: requestHeaders });
  // The sign-in page, not the landing: a shared device is ready for the
  // next person (04-screens § 17, design review M1, B-1). From an invite,
  // the next person comes back to it.
  const back = next ? `&next=${encodeURIComponent(next)}` : "";
  redirect(`/${locale}/sign-in?signedOut=1${back}`);
}
