import Link from "next/link";
import type { Locale } from "@/i18n/routing";

/**
 * "Paměť domu" in the documents' voice (02-design-system § 3; review M0,
 * M-3). Inside the app it leads to the buildings list, not the landing
 * (04-screens § 17).
 */
export function Wordmark({ locale, inApp = false }: { locale: Locale; inApp?: boolean }) {
  return (
    <Link
      href={inApp ? `/${locale}/b` : `/${locale}`}
      className="inline-flex min-h-(--tap-min) items-center font-serif text-lead font-semibold tracking-[-0.01em] text-ink"
    >
      Paměť domu
    </Link>
  );
}
