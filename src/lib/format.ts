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

const timeFormat = new Intl.DateTimeFormat("cs-CZ", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});
const dayMonth: Record<Locale, Intl.DateTimeFormat> = {
  cs: new Intl.DateTimeFormat("cs-CZ", { day: "numeric", month: "numeric", timeZone: TIME_ZONE }),
  en: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: TIME_ZONE }),
};

/** `20:41` in Prague (both languages use the 24-hour clock in the app). */
export function formatTime(date: Date): string {
  return timeFormat.format(date);
}

/**
 * When a message arrived, as the inbox list shows it (04-screens § 11):
 * `20:41` today, `včera` / `yesterday`, `5. 12.` this year, else the date.
 */
export function formatWhen(locale: Locale, date: Date, now: Date = new Date()): string {
  const day = pragueToday(date);
  const today = pragueToday(now);
  if (day === today) return formatTime(date);
  const days = daysUntil(day, today);
  if (days === 1) {
    return new Intl.RelativeTimeFormat(intlLocale[locale], { numeric: "auto" }).format(-1, "day");
  }
  if (day.slice(0, 4) === today.slice(0, 4)) {
    return dayMonth[locale].format(date).replace(/ /g, NBSP);
  }
  return formatDate(locale, date);
}

/** `8. 12. 2026 20:41` (titles, thread meta lines). */
export function formatDateTime(locale: Locale, date: Date): string {
  return `${formatDate(locale, date)}${NBSP}${formatTime(date)}`;
}

/**
 * How long ago, in the largest whole unit (04-screens § 15 "naposledy před
 * 2 h"): minutes, hours, days, then the date. Under a minute is "now".
 */
export function formatAgo(locale: Locale, date: Date, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  const relative = new Intl.RelativeTimeFormat(intlLocale[locale], {
    numeric: "auto",
    style: "short",
  });
  if (seconds < 60) return relative.format(0, "second");
  if (seconds < 3_600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3_600), "hour");
  if (seconds < 7 * 86_400) return relative.format(-Math.floor(seconds / 86_400), "day");
  return formatDate(locale, date);
}

/**
 * A processing time (C§18 "hotovo za 48 s"): seconds under two minutes,
 * then minutes, then hours; the unit after a no-break space.
 */
export function formatDuration(locale: Locale, ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  const number = (n: number) => new Intl.NumberFormat(intlLocale[locale]).format(n);
  if (seconds < 120) return `${number(seconds)}${NBSP}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return `${number(minutes)}${NBSP}min`;
  return `${number(Math.round(minutes / 60))}${NBSP}h`;
}
