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
const CS_SPACE_BEFORE_DASH = / –/g;
const CS_SPACED_DASH = /[  ]–[  ]/;
const EN_EM_DASH = /⁠?—/g;
const EN_OPENING_DOUBLE = /(?<=^|[\s(—⁠])"/g;
const EN_OPENING_SINGLE = /(?<=^|[\s(“])'/g;

/** For plain-string contexts (`<title>`, `aria-label`, meta): no elements. */
export function typesetText(locale: Locale, text: string): string {
  if (locale === "cs") {
    return text.replace(CS_ONE_LETTER_WORD, `$1${NBSP}`).replace(CS_SPACE_BEFORE_DASH, `${NBSP}–`);
  }
  return text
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
