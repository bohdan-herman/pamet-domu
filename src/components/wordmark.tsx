import Link from "next/link";
import type { Locale } from "@/i18n/routing";

/** "Paměť domu" in the documents' voice (02-design-system § 3; review M0, M-3). */
export function Wordmark({ locale }: { locale: Locale }) {
  return (
    <Link
      href={`/${locale}`}
      className="inline-flex min-h-(--tap-min) items-center font-serif text-lead font-semibold tracking-[-0.01em] text-ink"
    >
      Paměť domu
    </Link>
  );
}
