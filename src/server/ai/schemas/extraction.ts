import "server-only";
import { z } from "zod";
import {
  EQUIPMENT,
  FIELD_SPECS,
  INSPECTION_RESULTS,
  OUTCOMES,
  PERIOD_UNITS,
  PRICE_PERIODS,
  RULE_TOPICS,
  type EntityType,
  type Family,
  type FieldKey,
  type FieldValue,
} from "@/lib/extraction";

/**
 * Family schemas of pass 1 (M4.1, ADR 0008 step 3): zod, turned into the
 * JSON Schema of `output_config.format`. Every field is `{ value, quote,
 * page }`: the quote is copied verbatim from the page it names, so code can
 * check it (src/server/ai/verify). A fact the document does not state is
 * null, never guessed.
 */
export const QUOTE_MAX = 600;
export const MAX_RESOLUTIONS = 40;
export const MAX_DEFECTS = 30;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("ISO 8601 date (YYYY-MM-DD)");
const text = (max: number) => z.string().min(1).max(max);

const field = <T extends z.ZodType>(value: T, description: string) =>
  z
    .object({
      value,
      quote: z
        .string()
        .min(1)
        .max(QUOTE_MAX)
        .describe("The sentence that states the value, copied character for character"),
      page: z.number().int().min(1).max(200).describe("The page number the quote is on"),
    })
    .describe(description);

const MeetingFields = {
  meetingDate: field(isoDate, "Date of the assembly"),
  totalVotes: field(
    z.number().int().positive(),
    "Number of votes of all owners in the building",
  ).nullable(),
  presentShare: field(
    z.number().min(0).max(1),
    "Share of all votes present, as a fraction 0–1 (64.12 % → 0.6412)",
  ).nullable(),
};

const Resolution = z.object({
  number: field(text(20), "The resolution's number as written, e.g. 4 or 2021/4"),
  title: field(text(160), "A short title in the document's language (your wording)"),
  text: field(
    text(QUOTE_MAX),
    "The full text of the resolution, verbatim; the quote repeats the same text",
  ),
  outcome: field(z.enum(OUTCOMES), "Whether the resolution was adopted"),
  votesFor: field(z.number().int().min(0), "Votes for").nullable(),
  votesAgainst: field(z.number().int().min(0), "Votes against").nullable(),
  votesAbstain: field(z.number().int().min(0), "Abstentions").nullable(),
  topic: field(z.enum(RULE_TOPICS), "The house-rule topic the resolution is about"),
});

export const MinutesExtraction = z.object({
  ...MeetingFields,
  resolutions: z.array(Resolution).max(MAX_RESOLUTIONS),
});
export type MinutesExtraction = z.infer<typeof MinutesExtraction>;

export const ContractExtraction = z.object({
  counterpartyName: field(text(200), "The supplier's name, verbatim"),
  counterpartyIco: field(z.string().regex(/^\d{8}$/), "The supplier's IČO (8 digits)").nullable(),
  subject: field(text(200), "What the contract is for, in a few words (your wording)"),
  signedOn: field(isoDate, "Date of signature").nullable(),
  startDate: field(isoDate, "First day of the contract's term").nullable(),
  endDate: field(isoDate, "Last day of a fixed term; null for an indefinite term").nullable(),
  price: field(
    z.number().min(0),
    "The regular price in CZK as stated (e.g. 3200 or 1240000.50)",
  ).nullable(),
  pricePeriod: field(z.enum(PRICE_PERIODS), "How often the price is due").nullable(),
  vatIncluded: field(z.boolean(), "Whether the stated price includes VAT").nullable(),
  noticePeriod: field(
    z.object({ amount: z.number().int().min(1).max(120), unit: z.enum(PERIOD_UNITS) }),
    "The notice period",
  ).nullable(),
  autoRenewal: field(z.boolean(), "Whether the term renews unless notice is given").nullable(),
});
export type ContractExtraction = z.infer<typeof ContractExtraction>;

const Defect = z.object({
  description: field(text(QUOTE_MAX), "The defect as described, verbatim"),
  fixBy: field(isoDate, "The deadline to fix it").nullable(),
});

export const InspectionExtraction = z.object({
  equipment: field(z.enum(EQUIPMENT), "The equipment inspected"),
  performedOn: field(isoDate, "Date the inspection was performed"),
  result: field(z.enum(INSPECTION_RESULTS), "The conclusion of the report"),
  nextDueOn: field(isoDate, "When the next inspection of the same kind is due").nullable(),
  inspectorName: field(text(120), "The inspector's name, verbatim").nullable(),
  defects: z.array(Defect).max(MAX_DEFECTS),
});
export type InspectionExtraction = z.infer<typeof InspectionExtraction>;

export const FAMILY_SCHEMAS = {
  minutes: MinutesExtraction,
  contract: ContractExtraction,
  inspection: InspectionExtraction,
} as const;

export type FamilyOutput =
  | { family: "minutes"; data: MinutesExtraction }
  | { family: "contract"; data: ContractExtraction }
  | { family: "inspection"; data: InspectionExtraction };

export function parseFamilyOutput(family: Family, raw: unknown): FamilyOutput | null {
  switch (family) {
    case "minutes": {
      const parsed = MinutesExtraction.safeParse(raw);
      return parsed.success ? { family, data: parsed.data } : null;
    }
    case "contract": {
      const parsed = ContractExtraction.safeParse(raw);
      return parsed.success ? { family, data: parsed.data } : null;
    }
    case "inspection": {
      const parsed = InspectionExtraction.safeParse(raw);
      return parsed.success ? { family, data: parsed.data } : null;
    }
  }
}

/** One extracted field, flattened for storage and verification. */
export interface RawField {
  entityType: EntityType;
  /** Groups the fields of one register row: meeting, resolution:4, contract, inspection, defect:1. */
  entityKey: string;
  fieldKey: FieldKey;
  value: FieldValue;
  quote: string;
  page: number;
}

type AnyField = { value: FieldValue; quote: string; page: number } | null;

function push(out: RawField[], entityKey: string, fieldKey: FieldKey, f: AnyField): void {
  if (!f) return;
  out.push({
    entityType: FIELD_SPECS[fieldKey].entity,
    entityKey,
    fieldKey,
    value: f.value,
    quote: f.quote,
    page: f.page,
  });
}

/**
 * The fields of one family output in display order. Entity keys are stable
 * for the same document (a resolution's number, a defect's position), so a
 * re-extraction updates register rows instead of duplicating them.
 */
export function flattenFields(output: FamilyOutput): RawField[] {
  const out: RawField[] = [];
  if (output.family === "minutes") {
    const d = output.data;
    push(out, "meeting", "meeting.date", d.meetingDate);
    push(out, "meeting", "meeting.total_votes", d.totalVotes);
    push(out, "meeting", "meeting.present_share", d.presentShare);
    const seen = new Set<string>();
    d.resolutions.forEach((r, index) => {
      // A number the model repeats keeps its position, so keys stay unique.
      const number = r.number.value.trim().slice(0, 20) || String(index + 1);
      const key = seen.has(number) ? `resolution:${number}#${index + 1}` : `resolution:${number}`;
      seen.add(number);
      push(out, key, "resolution.number", r.number);
      push(out, key, "resolution.title", r.title);
      push(out, key, "resolution.text", r.text);
      push(out, key, "resolution.outcome", r.outcome);
      push(out, key, "resolution.votes_for", r.votesFor);
      push(out, key, "resolution.votes_against", r.votesAgainst);
      push(out, key, "resolution.votes_abstain", r.votesAbstain);
      push(out, key, "resolution.topic", r.topic);
    });
  } else if (output.family === "contract") {
    const d = output.data;
    push(out, "contract", "contract.counterparty_name", d.counterpartyName);
    push(out, "contract", "contract.counterparty_ico", d.counterpartyIco);
    push(out, "contract", "contract.subject", d.subject);
    push(out, "contract", "contract.signed_on", d.signedOn);
    push(out, "contract", "contract.start_date", d.startDate);
    push(out, "contract", "contract.end_date", d.endDate);
    push(out, "contract", "contract.price", d.price);
    push(out, "contract", "contract.price_period", d.pricePeriod);
    push(out, "contract", "contract.vat_included", d.vatIncluded);
    push(out, "contract", "contract.notice_period", d.noticePeriod);
    push(out, "contract", "contract.auto_renewal", d.autoRenewal);
  } else {
    const d = output.data;
    push(out, "inspection", "inspection.equipment", d.equipment);
    push(out, "inspection", "inspection.performed_on", d.performedOn);
    push(out, "inspection", "inspection.result", d.result);
    push(out, "inspection", "inspection.next_due_on", d.nextDueOn);
    push(out, "inspection", "inspection.inspector_name", d.inspectorName);
    d.defects.forEach((defect, index) => {
      push(out, `defect:${index + 1}`, "defect.description", defect.description);
      push(out, `defect:${index + 1}`, "defect.fix_by", defect.fixBy);
    });
  }
  return out;
}
