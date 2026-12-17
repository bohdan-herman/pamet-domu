import { Fragment, type ReactNode } from "react";
import type { Locale } from "@/i18n/routing";

/**
 * One typesetting step for rendered text (01-direction § 6; design review M0,
 * M-1, M-2, m-2): UI messages and, from M3, the text nodes of model answers.
 *
 * - cs: Public Sans kerns the en dash against an ordinary space, so a spaced
 *   dash is set with U+00A0 on both sides and a <wbr> after it (symmetric,
 *   stays at the end of a line, the line may still break after it).
 *   One-letter words keep the next word on their line.
 * - en: a word joiner before every em dash, so no line starts with a dash;
 *   straight quotes become typographic ones.
 */
const NBSP = " ";
const WORD_JOINER = "⁠";

const CS_ONE_LETTER_WORD = /(?<=^|[\s(„])([AIKOSUVZaikosuvz]) /g;
/** A spaced dash, whichever spaces the source used (messages carry U+00A0 already). */
const CS_SPACE_BEFORE_DASH = /[ \u00A0]–[ \u00A0]/g;
const CS_DASH_AT_END = /[ \u00A0]–$/g;
/** "s. 1", "č. 4", "čl. 14", "p. 2": the abbreviation stays with its number (m-1). */
const ABBREVIATION_NUMBER = /(?<![\p{L}])(s|p|č|čl|odst)\. (?=\d)/gu;
const CS_SPACED_DASH = /[  ]–[  ]/;
const EN_EM_DASH = /⁠?—/g;
const EN_OPENING_DOUBLE = /(?<=^|[\s(—⁠])"/g;
const EN_OPENING_SINGLE = /(?<=^|[\s(“])'/g;

/** For plain-string contexts (`<title>`, `aria-label`, meta): no elements. */
export function typesetText(locale: Locale, text: string): string {
  const numbers = text.replace(ABBREVIATION_NUMBER, `$1.${NBSP}`);
  if (locale === "cs") {
    // A spaced dash gets no-break spaces on both sides: with an ordinary
    // space after it Public Sans sets "2025 –listopad" (design review M8,
    // m-1). Plain strings cannot carry <wbr>, so the line breaks elsewhere.
    return numbers
      .replace(CS_ONE_LETTER_WORD, `$1${NBSP}`)
      .replace(CS_SPACE_BEFORE_DASH, `${NBSP}–${NBSP}`)
      .replace(CS_DASH_AT_END, `${NBSP}–`);
  }
  return numbers
    .replace(EN_EM_DASH, `${WORD_JOINER}—`)
    .replace(EN_OPENING_DOUBLE, "“")
    .replace(/"/g, "”")
    .replace(EN_OPENING_SINGLE, "‘")
    .replace(/'/g, "’");
}

/** For rendered text: a string, or fragments with <wbr> after Czech dashes. */
export function typeset(locale: Locale, text: string): ReactNode {
  const plain = typesetText(locale, text);
  if (locale !== "cs") return plain;
  const parts = plain.split(CS_SPACED_DASH);
  if (parts.length === 1) return plain;
  return parts.map((part, index) =>
    index === parts.length - 1 ? (
      <Fragment key={index}>{part}</Fragment>
    ) : (
      <Fragment key={index}>
        {`${part}${NBSP}–${NBSP}`}
        <wbr />
      </Fragment>
    ),
  );
}
