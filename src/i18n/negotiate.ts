import { routing, type Locale } from "./routing";

/**
 * Picks the best supported locale from an Accept-Language header
 * (RFC 9110 § 12.5.4): highest q first, header order on ties, primary
 * subtag match ("cs-CZ" → "cs"). Falls back to the default locale (Czech).
 */
export function negotiateLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return routing.defaultLocale;

  const ranked = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q === undefined ? 1 : Number(q.slice(2));
      return { primary: tag.trim().toLowerCase().split("-")[0] ?? "", weight, index };
    })
    .filter((entry) => Number.isFinite(entry.weight) && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);

  for (const { primary } of ranked) {
    const match = routing.locales.find((locale) => locale === primary);
    if (match) return match;
  }
  return routing.defaultLocale;
}
