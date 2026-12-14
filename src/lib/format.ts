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

/** A calendar day (`2027-03-31`) as `31. 3. 2027`; noon UTC keeps it on its day in Prague. */
export function formatDay(locale: Locale, day: string): string {
  return formatDate(locale, new Date(`${day}T12:00:00Z`));
}

const intlLocale: Record<Locale, string> = { cs: "cs-CZ", en: "en-GB" };

/** `4 850 Kč` (whole crowns without decimals), never broken across lines. */
export function formatMoney(locale: Locale, amount: number, currency = "CZK"): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })
    .format(amount)
    .replace(/ /g, NBSP);
}

/** A share 0–1 as `64,1 %`. */
export function formatPercent(locale: Locale, share: number): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "percent",
    maximumFractionDigits: 1,
  })
    .format(share)
    .replace(/ /g, NBSP);
}

/** Whole days from `today` to `day` (negative when past), both `YYYY-MM-DD`. */
export function daysUntil(today: string, day: string): number {
  return Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
}

/** Today's date in Prague as `YYYY-MM-DD`. */
export function pragueToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}
