"use client";

import { useEffect, useRef, useState } from "react";

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptLoaded: Promise<void> | undefined;

/** Inserted by our own (nonce-trusted) code, so CSP 'strict-dynamic' allows it. */
function loadScript(): Promise<void> {
  scriptLoaded ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoaded = undefined;
      reject(new Error("turnstile script failed"));
    };
    document.head.appendChild(script);
  });
  return scriptLoaded;
}

/**
 * Cloudflare Turnstile, rendered explicitly. The token travels in a hidden
 * input named turnstileToken (and to `onToken`, for callers without a
 * form); a new `resetKey` (one per submission) resets the widget, because
 * a token is valid only once.
 */
export function TurnstileWidget({
  siteKey,
  action,
  locale,
  label,
  resetKey,
  onToken,
}: {
  siteKey: string;
  action: "sign-in" | "sign-up" | "demo";
  locale: string;
  label: string;
  resetKey: unknown;
  onToken?: (token: string) => void;
}) {
  const tokenCallback = useRef(onToken);
  useEffect(() => {
    tokenCallback.current = onToken;
  });
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [token, setToken] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !container.current || !window.turnstile) return;
        widget.current = window.turnstile.render(container.current, {
          sitekey: siteKey,
          action,
          language: locale,
          "response-field": false,
          "refresh-expired": "auto",
          size: "flexible", // as wide as the fields (design review M1, m-11)
          callback: (value: string) => {
            setToken(value);
            tokenCallback.current?.(value);
          },
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => undefined); // the server refuses a missing token
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, action, locale]);

  useEffect(() => {
    if (widget.current && window.turnstile) {
      window.turnstile.reset(widget.current);
      setToken("");
    }
  }, [resetKey]);

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <p className="field-hint">{label}</p>
      <div ref={container} className="min-h-16" />
      <input type="hidden" name="turnstileToken" value={token} />
    </div>
  );
}
