import type { Locale } from "@/i18n/routing";

/**
 * Formats from 02-design-system § 9. Times are shown in Prague time for
 * everyone: buildings are Czech, and a server render must not depend on
 * the Worker's location.
 */
const TIME_ZONE = "Europe/Prague";
const NBSP = " ";

const dateFormats: Record<Locale, Intl.DateTimeFormat> = {
  cs: new Intl.DateTimeFormat("cs-CZ", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: TIME_ZONE,
  }),
  en: new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TIME_ZONE,
  }),
};

/** `8. 12. 2026` / `8 Dec 2026`, never broken across lines. */
export function formatDate(locale: Locale, date: Date): string {
  return dateFormats[locale].format(date).replace(/ /g, NBSP);
}

const grouped = new Intl.NumberFormat("cs-CZ", { useGrouping: true });

/** A unit's share as the exact fraction from the database: `25/4 850`. */
export function formatShare(numerator: number, denominator: number): string {
  return `${grouped.format(numerator)}/${grouped.format(denominator)}`;
}
