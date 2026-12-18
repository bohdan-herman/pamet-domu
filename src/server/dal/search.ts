import "server-only";

/**
 * The pure parts of the list searches (drive, resolutions log): people type
 * Czech without háčky and čárky, in capitals, words in any order, and `%`
 * or `_` meaning themselves. SQL compares `lower(public.unaccent(column))`
 * with the folded words.
 */

/** At most this many words of a search are used. */
export const MAX_SEARCH_WORDS = 8;

/** Lower case without diacritics: "VÝTAH" → "vytah" (as unaccent and cs_simple fold). */
export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** A LIKE pattern that matches `text` literally: `%`, `_` and `\` escaped. */
export const likeLiteral = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/**
 * The search's words as literal LIKE fragments: folded, split on white
 * space, distinct, at most eight. Each must appear somewhere (any order):
 * "smlouva vytahu" finds "Smlouva o servisu VÝTAHU".
 */
export function likeWords(q: string): string[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, MAX_SEARCH_WORDS).map(likeLiteral);
}
