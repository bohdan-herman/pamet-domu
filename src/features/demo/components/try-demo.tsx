"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/form-alert";
import { TurnstileWidget } from "@/components/ui/turnstile";
import { useOnline } from "@/components/ui/use-online";
import { usePageshowReset } from "@/components/ui/use-pageshow-reset";
import type { Locale } from "@/i18n/routing";

export interface TryDemoLabels {
  tryDemo: string;
  starting: string;
  startingSlow: string;
  turnstile: string;
  rateLimited: string;
  full: string;
  error: string;
  retry: string;
  offline: string;
}

type Phase = "idle" | "verifying" | "starting" | "rate_limited" | "full" | "error";

/** The failure phase of a start the server refused. */
async function failureOf(response: Response): Promise<Phase> {
  if (response.status === 429) return "rate_limited";
  const body: unknown = await response.json().catch(() => null);
  const full =
    typeof body === "object" && body !== null && "code" in body && body.code === "demo_full";
  return full ? "full" : "error";
}

/**
 * The persona picker's path from the start answer: same-site paths only.
 * (Checked by hand: zod would be the landing's largest client dependency.)
 */
function redirectOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("redirect" in body)) return null;
  const { redirect } = body;
  return typeof redirect === "string" && /^\/(cs|en)\/demo\/[0-9a-f-]{36}$/.test(redirect)
    ? redirect
    : null;
}

/** After this long the loading line explains what takes the time (04-screens § 1). */
const SLOW_MS = 8000;

/**
 * "Vyzkoušet demo" (04-screens § 1, M7.4): the landing's only client
 * island. With Turnstile on, the first press shows the widget under the
 * button and the start goes out as soon as it hands over a token; without
 * it, the press starts at once. The session cookie arrives with the answer
 * and the browser opens the persona picker. A page restored from the
 * back/forward cache shows the button again instead of a frozen spinner.
 */
export function TryDemo({
  locale,
  turnstileSiteKey,
  labels,
}: {
  locale: Locale;
  turnstileSiteKey: string | null;
  labels: TryDemoLabels;
}) {
  const online = useOnline();
  const [phase, setPhase] = useState<Phase>("idle");
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  usePageshowReset(() => {
    setPhase("idle");
    setSlow(false);
    setAttempt((n) => n + 1);
  });

  useEffect(() => {
    if (phase !== "starting") return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  async function start(turnstileToken?: string) {
    setPhase("starting");
    setSlow(false);
    try {
      const response = await fetch("/api/demo/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, ...(turnstileToken ? { turnstileToken } : {}) }),
      });
      const redirect = response.ok ? redirectOf(await response.json().catch(() => null)) : null;
      if (redirect) {
        window.location.assign(redirect);
        return;
      }
      setPhase(response.ok ? "error" : await failureOf(response));
    } catch {
      setPhase("error");
    }
    setAttempt((n) => n + 1); // a used Turnstile token is worthless: fresh widget
  }

  const press = () => {
    if (!turnstileSiteKey) return void start();
    setPhase("verifying");
  };

  const busy = phase === "starting";
  const failed = phase === "rate_limited" || phase === "full" || phase === "error";

  return (
    <div className="flex w-full flex-col items-start gap-3 sm:w-auto">
      <div className="flex w-full flex-wrap items-center gap-x-6 gap-y-3 sm:w-auto">
        <button
          type="button"
          className="btn btn-primary w-full sm:w-auto"
          onClick={busy || phase === "verifying" ? undefined : press}
          disabled={!online}
          aria-disabled={busy || phase === "verifying" ? true : undefined}
          aria-busy={busy || undefined}
          aria-describedby={!online ? "try-demo-offline" : undefined}
        >
          {busy ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
          {failed ? labels.retry : labels.tryDemo}
        </button>
      </div>

      <div aria-live="polite" className="flex flex-col gap-2 text-sm">
        {busy ? (
          <p className="text-ink-muted">{slow ? labels.startingSlow : labels.starting}</p>
        ) : null}
        {phase === "rate_limited" ? <Alert tone="danger">{labels.rateLimited}</Alert> : null}
        {phase === "full" ? <Alert tone="danger">{labels.full}</Alert> : null}
        {phase === "error" ? <Alert tone="danger">{labels.error}</Alert> : null}
        {!online ? (
          <p id="try-demo-offline" className="text-ink-muted">
            {labels.offline}
          </p>
        ) : null}
      </div>

      {turnstileSiteKey && phase === "verifying" ? (
        <div className="w-full max-w-sm">
          <TurnstileWidget
            siteKey={turnstileSiteKey}
            action="demo"
            locale={locale}
            label={labels.turnstile}
            resetKey={attempt}
            onToken={(token) => void start(token)}
          />
        </div>
      ) : null}
    </div>
  );
}
