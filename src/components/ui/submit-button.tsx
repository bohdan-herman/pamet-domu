"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

const SHOW_AFTER_MS = 300;
const KEEP_FOR_MS = 500;

/**
 * Whether a spinner should show for a pending action (C§1, common state
 * rules): only after 300 ms, so fast answers show nothing, and then for at
 * least 500 ms, so it never flickers.
 */
export function useDelayedSpinner(pending: boolean): boolean {
  const [shownAt, setShownAt] = useState<number | null>(null);
  useEffect(() => {
    if (pending) {
      const timer = setTimeout(() => setShownAt(Date.now()), SHOW_AFTER_MS);
      return () => clearTimeout(timer);
    }
    if (shownAt === null) return;
    const timer = setTimeout(
      () => setShownAt(null),
      Math.max(0, shownAt + KEEP_FOR_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pending, shownAt]);
  return shownAt !== null;
}

/**
 * A form's submit button. While the action runs it stays in its own colours
 * (pending is not disabled: design review M1, M-3), is `aria-busy`, ignores
 * repeated presses and shows a spinner before the label.
 */
export function SubmitButton({
  children,
  variant = "primary",
  className,
  name,
  value,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
  /** For forms with two answers (allow / deny): sent with the form data. */
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  const spinner = useDelayedSpinner(pending);
  return (
    <button
      type="submit"
      name={name}
      value={value}
      aria-busy={pending || undefined}
      onClick={(event) => {
        if (pending) event.preventDefault();
      }}
      className={`btn btn-${variant} ${className ?? ""}`}
    >
      {spinner ? <LoaderCircle aria-hidden className="spinner" strokeWidth={1.75} /> : null}
      {children}
    </button>
  );
}
