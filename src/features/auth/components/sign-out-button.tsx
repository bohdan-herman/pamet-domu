import { LogOut } from "lucide-react";
import { signOut } from "../actions";

/** A plain form: works without JavaScript; the session row is deleted server-side. */
export function SignOutButton({
  locale,
  label,
  variant,
}: {
  locale: string;
  label: string;
  variant: "nav" | "rail" | "button";
}) {
  const className =
    variant === "nav"
      ? "navitem w-full"
      : variant === "rail"
        ? "railitem w-full"
        : "btn btn-secondary";
  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className={className}>
        <LogOut aria-hidden strokeWidth={1.75} />
        {label}
      </button>
    </form>
  );
}
