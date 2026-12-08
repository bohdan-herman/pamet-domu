import { CircleAlert } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, Ref } from "react";

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name"> {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  /** Replaces the plain <input> (e.g. a password input with a toggle). */
  control?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/**
 * C§2: label, hint, input, message. Hint and error are linked through
 * aria-describedby; an error sets aria-invalid. No hooks: server-safe.
 */
export function TextField({
  name,
  label,
  hint,
  error,
  control,
  className,
  ref,
  ...input
}: TextFieldProps) {
  const id = `field-${name}`;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      ) : null}
      {control ?? (
        <input
          ref={ref}
          id={id}
          name={name}
          className={`input ${className ?? ""}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
      )}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="field-error">
      <CircleAlert aria-hidden strokeWidth={1.75} />
      <span>{children}</span>
    </p>
  );
}
