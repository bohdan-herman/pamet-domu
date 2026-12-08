"use client";

import { useParams } from "next/navigation";
import { systemMessages } from "@/i18n/system-messages";

// Server error page (04-screens § 17). The digest is the support code: it is
// logged on the server next to the error, and it reveals nothing itself.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { locale } = useParams<{ locale: string }>();
  const t = locale === "en" ? systemMessages.en : systemMessages.cs;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-reading flex-col justify-center px-4 py-16">
      <h1 className="text-heading font-semibold">{t.errorTitle}</h1>
      <p className="mt-2 text-ink-muted">{t.errorBody}</p>
      {error.digest ? (
        <p className="mt-2 text-sm text-ink-muted">
          {t.errorCodeLabel} <code className="font-mono">{error.digest}</code>
        </p>
      ) : null}
      <p className="mt-6">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-(--tap-min) items-center rounded-control bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover"
        >
          {t.errorAction}
        </button>
      </p>
    </main>
  );
}
