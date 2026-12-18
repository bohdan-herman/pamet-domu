/**
 * Extraction vocabulary shared by the server and the review UI (M4,
 * architecture § 7.2): document families, the fields each family yields,
 * how a field's value is checked against its quote, and how the board may
 * edit it. Pure and client-safe; the model-facing zod schemas live in
 * src/server/ai/schemas/extraction.ts.
 */
import type { DocType } from "./documents";

export const FAMILIES = ["minutes", "contract", "inspection"] as const;
export type Family = (typeof FAMILIES)[number];

/**
 * Which document types are extracted. Bylaws and house rules are not: their
 * articles serve answers through the chunker, and the review screen shows
 * them with no fields (04-screens § 8, "document with 0 fields").
 */
export const FAMILY_OF: Partial<Record<DocType, Family>> = {
  assembly_minutes: "minutes",
  contract: "contract",
  inspection_report: "inspection",
};

/**
 * How a value is checked against its quote (src/server/ai/verify/values.ts):
 * - date, money, integer, share, period: parsed from the quote with Czech
 *   number, date and money rules and compared;
 * - token: the value appears in the quote as a whole word (numbers, IČO);
 * - verbatim: the value itself is text of the page (located like a quote);
 * - enum, boolean: keywords where a table exists, otherwise a judgement;
 * - summary: the model's wording; only the quote is checked.
 */
export type FieldKind =
  | "date"
  | "money"
  | "integer"
  | "share"
  | "period"
  | "token"
  | "verbatim"
  | "enum"
  | "boolean"
  | "summary";

export const RULE_TOPICS = [
  "pets",
  "ac_units_and_facade",
  "short_term_rental",
  "noise_and_quiet_hours",
  "smoking",
  "bicycles_and_storage",
  "common_areas_use",
  "renovations_and_alterations",
  "windows_and_balconies",
  "contributions_and_repair_fund",
  "parking",
  "waste",
  "keys_and_access",
  "insurance",
  "governance",
  "other",
] as const;
export type RuleTopic = (typeof RULE_TOPICS)[number];

export const OUTCOMES = ["adopted", "rejected"] as const;
export const PRICE_PERIODS = ["one_off", "monthly", "quarterly", "yearly"] as const;
export const EQUIPMENT = [
  "gas",
  "lift",
  "electrical",
  "lightning_protection",
  "chimney",
  "fire_extinguishers",
  "fire_hydrants",
  "other",
] as const;
export type Equipment = (typeof EQUIPMENT)[number];
export const INSPECTION_RESULTS = ["pass", "pass_with_defects", "fail"] as const;
export const PERIOD_UNITS = ["days", "months", "years"] as const;

/** Entities a field feeds: one row in a register, or the meeting / a defect. */
export type EntityType = "document" | "resolution" | "contract" | "inspection" | "obligation";

export interface FieldSpec {
  kind: FieldKind;
  entity: EntityType;
  /** Allowed values of an enum field. */
  values?: readonly string[];
  /** Rejecting a key field rejects its whole register row. */
  key?: boolean;
}

export const FIELD_SPECS = {
  "meeting.date": { kind: "date", entity: "document", key: true },
  "meeting.total_votes": { kind: "integer", entity: "document" },
  "meeting.present_share": { kind: "share", entity: "document" },
  "resolution.number": { kind: "token", entity: "resolution", key: true },
  "resolution.title": { kind: "summary", entity: "resolution" },
  "resolution.text": { kind: "verbatim", entity: "resolution", key: true },
  "resolution.outcome": { kind: "enum", entity: "resolution", values: OUTCOMES },
  "resolution.votes_for": { kind: "integer", entity: "resolution" },
  "resolution.votes_against": { kind: "integer", entity: "resolution" },
  "resolution.votes_abstain": { kind: "integer", entity: "resolution" },
  "resolution.topic": { kind: "enum", entity: "resolution", values: RULE_TOPICS },
  "contract.counterparty_name": { kind: "verbatim", entity: "contract", key: true },
  "contract.counterparty_ico": { kind: "token", entity: "contract" },
  "contract.subject": { kind: "summary", entity: "contract" },
  "contract.signed_on": { kind: "date", entity: "contract" },
  "contract.start_date": { kind: "date", entity: "contract" },
  "contract.end_date": { kind: "date", entity: "contract" },
  "contract.price": { kind: "money", entity: "contract" },
  "contract.price_period": { kind: "enum", entity: "contract", values: PRICE_PERIODS },
  "contract.vat_included": { kind: "boolean", entity: "contract" },
  "contract.notice_period": { kind: "period", entity: "contract" },
  "contract.auto_renewal": { kind: "boolean", entity: "contract" },
  "inspection.equipment": { kind: "enum", entity: "inspection", values: EQUIPMENT, key: true },
  "inspection.performed_on": { kind: "date", entity: "inspection", key: true },
  "inspection.result": { kind: "enum", entity: "inspection", values: INSPECTION_RESULTS },
  "inspection.next_due_on": { kind: "date", entity: "inspection" },
  "inspection.inspector_name": { kind: "verbatim", entity: "inspection" },
  "defect.description": { kind: "verbatim", entity: "obligation", key: true },
  "defect.fix_by": { kind: "date", entity: "obligation" },
} as const satisfies Record<string, FieldSpec>;

export type FieldKey = keyof typeof FIELD_SPECS;
export const FIELD_KEYS = Object.keys(FIELD_SPECS) as FieldKey[];
export const isFieldKey = (key: string): key is FieldKey => key in FIELD_SPECS;
export const specOf = (key: FieldKey): FieldSpec => FIELD_SPECS[key];

export interface Period {
  amount: number;
  unit: (typeof PERIOD_UNITS)[number];
}

/** A field's value as stored (value_json): its shape follows the kind. */
export type FieldValue = string | number | boolean | Period | null;

export const VERIFICATIONS = [
  "verified_exact",
  "verified_normalized",
  "verified_relocated",
  "verified_by_citation",
  "unverified",
  "edited_by_board",
] as const;
export type Verification = (typeof VERIFICATIONS)[number];

/** Bulk confirm takes only these (C§23): never by-citation or unverified. */
export const isDeterministicallyVerified = (v: Verification): boolean =>
  v === "verified_exact" || v === "verified_normalized" || v === "verified_relocated";

/** The badge family of 02-design-system § 8.2. */
export type Badge = "verified" | "citation" | "unverified" | "edited";
export function badgeOf(v: Verification): Badge {
  if (isDeterministicallyVerified(v)) return "verified";
  if (v === "verified_by_citation") return "citation";
  if (v === "edited_by_board") return "edited";
  return "unverified";
}

/**
 * Why a field got its status, as a code (the review row explains it in one
 * sentence): quote_* from locating the quote, value_* from the value check.
 */
export const VERIFY_DETAILS = [
  "quote_exact",
  "quote_normalized",
  "quote_relocated",
  "quote_not_found",
  "value_mismatch",
  "date_from_words",
  "judgement",
  "cited",
  "edited",
] as const;
export type VerifyDetail = (typeof VERIFY_DETAILS)[number];

export const REVIEW_STATUSES = ["pending", "confirmed", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
