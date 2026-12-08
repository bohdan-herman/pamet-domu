"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

/** Password input with a show/hide toggle (04-screens § 2). */
export function PasswordInput({
  name,
  autoComplete,
  invalid,
  describedBy,
  labels,
  minLength,
}: {
  name: string;
  autoComplete: "current-password" | "new-password";
  invalid: boolean;
  describedBy?: string;
  labels: { show: string; hide: string };
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={`field-${name}`}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        required
        minLength={minLength}
        maxLength={128}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="input pr-11 pointer-coarse:pr-12"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? labels.hide : labels.show}
        aria-pressed={visible}
        className="btn btn-ghost btn-icon absolute inset-y-0 right-0 h-full"
      >
        {visible ? (
          <EyeOff aria-hidden strokeWidth={1.75} />
        ) : (
          <Eye aria-hidden strokeWidth={1.75} />
        )}
      </button>
    </div>
  );
}
