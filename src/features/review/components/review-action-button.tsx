"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "@/components/ui/toaster";

/**
 * A button that runs one typed review action (mark reviewed, retry the
 * extraction, answer a supersession) and reports the outcome: a toast on
 * success, the server's message inline otherwise.
 */
export function ReviewActionButton({
  action,
  className,
  children,
}: {
  action: () => Promise<{ ok: true; message: string } | { ok: false; message: string }>;
  className: string;
  children: ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (pending) return;
          setError(null);
          startTransition(async () => {
            const result = await action();
            if (result.ok) toast(result.message);
            else setError(result.message);
          });
        }}
      >
        {children}
      </button>
      {error ? (
        <span role="alert" className="field-error">
          {error}
        </span>
      ) : null}
    </span>
  );
}
