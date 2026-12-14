import "server-only";
import {
  FIELD_SPECS,
  type FieldValue,
  type Period,
  type Verification,
  type VerifyDetail,
} from "@/lib/extraction";
import type { RawField } from "@/server/ai/schemas/extraction";
import { PageIndex, type Location, type PageText } from "./locate";
import {
  checkDate,
  checkInteger,
  checkKeyword,
  checkMoney,
  checkPeriod,
  checkShare,
  checkToken,
  type ValueCheck,
} from "./values";

/**
 * Deterministic verification of pass 1 (M4.3, architecture § 7.2): the
 * quote must be text of the page it names (or of a neighbour), and the
 * value must be what the quote says. Nothing here calls a model; a field
 * that fails stays `unverified` for pass 2 and the board.
 */
export interface VerifiedField extends RawField {
  verification: Verification;
  detail: VerifyDetail;
  /** Where the evidence is; null when the quote was not found. */
  location: Location | null;
}

const isPeriod = (value: FieldValue): value is Period =>
  typeof value === "object" && value !== null && "amount" in value && "unit" in value;

function checkValue(field: RawField, quote: string, index: PageIndex): ValueCheck {
  const spec = FIELD_SPECS[field.fieldKey];
  const { value } = field;
  switch (spec.kind) {
    case "date":
      return typeof value === "string" ? checkDate(value, quote) : "mismatch";
    case "integer":
      return typeof value === "number" ? checkInteger(value, quote) : "mismatch";
    case "money":
      return typeof value === "number" ? checkMoney(value, quote) : "mismatch";
    case "share":
      return typeof value === "number" ? checkShare(value, quote) : "mismatch";
    case "period":
      return isPeriod(value) ? checkPeriod(value, quote) : "mismatch";
    case "token":
      return typeof value === "string" ? checkToken(value, quote) : "mismatch";
    case "verbatim":
      // The value itself must be text of the document, near the quote.
      return typeof value === "string" && index.locate(value, field.page) ? "match" : "mismatch";
    case "enum":
    case "boolean":
      return checkKeyword(field.fieldKey, value, quote);
    case "summary":
      return "judgement";
  }
}

const STATUS: Record<Location["method"], Verification> = {
  exact: "verified_exact",
  normalized: "verified_normalized",
  relocated: "verified_relocated",
};
const DETAIL: Record<Location["method"], VerifyDetail> = {
  exact: "quote_exact",
  normalized: "quote_normalized",
  relocated: "quote_relocated",
};

export function verifyField(field: RawField, index: PageIndex): VerifiedField {
  const location = index.locate(field.quote, field.page);
  if (!location) {
    return { ...field, verification: "unverified", detail: "quote_not_found", location: null };
  }
  const check = checkValue(field, field.quote, index);
  if (check === "mismatch") {
    return { ...field, verification: "unverified", detail: "value_mismatch", location };
  }
  if (check === "match_words") {
    const verification =
      location.method === "exact" ? "verified_normalized" : STATUS[location.method];
    return { ...field, verification, detail: "date_from_words", location };
  }
  return {
    ...field,
    verification: STATUS[location.method],
    detail: check === "judgement" ? "judgement" : DETAIL[location.method],
    location,
  };
}

export function verifyFields(fields: RawField[], pages: PageText[]): VerifiedField[] {
  const index = new PageIndex(pages);
  return fields.map((field) => verifyField(field, index));
}

export { cleanQuote, PageIndex, type Location, type PageText } from "./locate";
