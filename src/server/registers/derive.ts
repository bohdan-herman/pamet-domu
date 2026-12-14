import "server-only";
import {
  EQUIPMENT,
  INSPECTION_RESULTS,
  isFieldKey,
  PRICE_PERIODS,
  RULE_TOPICS,
  specOf,
  type FieldKey,
  type FieldValue,
  type Period,
  type ReviewStatus,
} from "@/lib/extraction";

/**
 * Register rows and deadlines derived from a document's extracted fields
 * (M4.5, architecture § 7.2 step "derive"). Pure: the same fields always
 * give the same rows, keyed by (document, entity key), so the derive step
 * and every review action can re-run it and upsert the result. A rejected
 * key field drops its row; a rejected other field leaves that column empty.
 * A row is confirmed when every field it is built from is confirmed.
 */
export interface FieldRow {
  fieldKey: string;
  entityKey: string;
  value: unknown;
  reviewStatus: ReviewStatus;
  pageNo: number | null;
  charStart: number | null;
  charEnd: number | null;
}

export interface Source {
  sourcePage: number | null;
  charStart: number | null;
  charEnd: number | null;
}

export interface ResolutionRow extends Source {
  entityKey: string;
  meetingDate: string | null;
  number: string;
  title: string;
  text: string;
  outcome: "adopted" | "rejected" | "unknown";
  votesFor: number | null;
  votesAgainst: number | null;
  votesAbstain: number | null;
  totalVotes: number | null;
  presentShare: number | null;
  topic: (typeof RULE_TOPICS)[number];
  reviewStatus: ReviewStatus;
}

export interface ContractRow extends Source {
  entityKey: string;
  counterpartyName: string;
  counterpartyIco: string | null;
  subject: string | null;
  signedOn: string | null;
  priceMinor: number | null;
  pricePeriod: (typeof PRICE_PERIODS)[number] | null;
  vatIncluded: boolean | null;
  startDate: string | null;
  endDate: string | null;
  noticePeriod: Period | null;
  autoRenewal: boolean | null;
  nextNoticeOn: string | null;
  reviewStatus: ReviewStatus;
}

export interface InspectionRow extends Source {
  entityKey: string;
  equipment: (typeof EQUIPMENT)[number];
  performedOn: string;
  result: (typeof INSPECTION_RESULTS)[number] | "unknown";
  nextDueOn: string | null;
  inspectorName: string | null;
  defectsCount: number;
  reviewStatus: ReviewStatus;
}

export type ObligationSource = "inspection_due" | "defect_fix" | "contract_notice" | "contract_end";

export interface ObligationRow {
  entityKey: string;
  source: ObligationSource;
  /** The subject: an equipment key, a supplier's name or a defect's text (the UI labels it). */
  title: string;
  detail: string | null;
  dueOn: string;
  visibility: "board" | "owners";
  pageNo: number | null;
  reviewStatus: ReviewStatus;
}

export interface Derived {
  resolutions: ResolutionRow[];
  contracts: ContractRow[];
  inspections: InspectionRow[];
  obligations: ObligationRow[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (v: unknown): string | null => (typeof v === "string" && ISO.test(v) ? v : null);
const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const asInt = (v: unknown): number | null => {
  const n = asNumber(v);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
};
const asText = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const asBool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
const asEnum = <T extends string>(values: readonly T[], v: unknown): T | null =>
  typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : null;
const asPeriod = (v: unknown): Period | null => {
  if (typeof v !== "object" || v === null) return null;
  const { amount, unit } = v as { amount?: unknown; unit?: unknown };
  const n = asInt(amount);
  return n && (unit === "days" || unit === "months" || unit === "years")
    ? { amount: n, unit }
    : null;
};

/** The last day to give notice: the end of the term minus the notice period. */
export function noticeDeadline(endDate: string, period: Period): string {
  const [y = 0, m = 1, d = 1] = endDate.split("-").map(Number);
  if (period.unit === "days") {
    return new Date(Date.UTC(y, m - 1, d - period.amount)).toISOString().slice(0, 10);
  }
  const months = period.unit === "months" ? period.amount : period.amount * 12;
  const target = new Date(Date.UTC(y, m - 1 - months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

class Entity {
  constructor(private readonly rows: FieldRow[]) {}

  private live(key: FieldKey): FieldRow | undefined {
    return this.rows.find((row) => row.fieldKey === key && row.reviewStatus !== "rejected");
  }

  value(key: FieldKey): unknown {
    return this.live(key)?.value ?? null;
  }

  /** A key field rejected (or missing) means the row does not exist. */
  hasKeys(): boolean {
    return this.rows
      .filter((row) => isFieldKey(row.fieldKey) && specOf(row.fieldKey).key)
      .every((row) => row.reviewStatus !== "rejected");
  }

  source(key: FieldKey): Source {
    const row = this.live(key);
    return {
      sourcePage: row?.pageNo ?? null,
      charStart: row?.charStart ?? null,
      charEnd: row?.charEnd ?? null,
    };
  }

  page(key: FieldKey): number | null {
    return this.live(key)?.pageNo ?? null;
  }

  status(extra: FieldRow[] = []): ReviewStatus {
    const live = [...this.rows, ...extra].filter((row) => row.reviewStatus !== "rejected");
    return live.length > 0 && live.every((row) => row.reviewStatus === "confirmed")
      ? "confirmed"
      : "pending";
  }

  fields(keys: FieldKey[]): FieldRow[] {
    return this.rows.filter((row) => keys.includes(row.fieldKey as FieldKey));
  }
}

function group(fields: FieldRow[]): Map<string, Entity> {
  const by = new Map<string, FieldRow[]>();
  for (const field of fields) {
    by.set(field.entityKey, [...(by.get(field.entityKey) ?? []), field]);
  }
  return new Map([...by].map(([key, rows]) => [key, new Entity(rows)]));
}

export function deriveRegisters(
  fields: FieldRow[],
  document: { visibility: "board" | "owners" | "unit"; documentDate: string | null },
): Derived {
  const entities = group(fields);
  const out: Derived = { resolutions: [], contracts: [], inspections: [], obligations: [] };

  // ── minutes ──
  const meeting = entities.get("meeting");
  const meetingDate = asDate(meeting?.value("meeting.date")) ?? document.documentDate;
  const meetingRows = meeting?.fields(["meeting.date"]) ?? [];
  for (const [key, entity] of entities) {
    if (!key.startsWith("resolution:") || !entity.hasKeys()) continue;
    const number = asText(entity.value("resolution.number"), 20);
    const text = asText(entity.value("resolution.text"), 600);
    if (!number || !text) continue;
    out.resolutions.push({
      entityKey: key,
      meetingDate,
      number,
      title: asText(entity.value("resolution.title"), 200) ?? text.slice(0, 200),
      text,
      outcome:
        asEnum(["adopted", "rejected"] as const, entity.value("resolution.outcome")) ?? "unknown",
      votesFor: asInt(entity.value("resolution.votes_for")),
      votesAgainst: asInt(entity.value("resolution.votes_against")),
      votesAbstain: asInt(entity.value("resolution.votes_abstain")),
      totalVotes: asInt(meeting?.value("meeting.total_votes")) || null,
      presentShare: asNumber(meeting?.value("meeting.present_share")),
      topic: asEnum(RULE_TOPICS, entity.value("resolution.topic")) ?? "other",
      reviewStatus: entity.status(meetingRows),
      ...entity.source("resolution.text"),
    });
  }

  // ── contract ──
  const contract = entities.get("contract");
  if (contract?.hasKeys()) {
    const name = asText(contract.value("contract.counterparty_name"), 200);
    if (name) {
      const endDate = asDate(contract.value("contract.end_date"));
      const noticePeriod = asPeriod(contract.value("contract.notice_period"));
      const autoRenewal = asBool(contract.value("contract.auto_renewal"));
      const price = asNumber(contract.value("contract.price"));
      const ico = asText(contract.value("contract.counterparty_ico"), 8);
      const nextNoticeOn =
        autoRenewal && endDate && noticePeriod ? noticeDeadline(endDate, noticePeriod) : null;
      const status = contract.status();
      out.contracts.push({
        entityKey: "contract",
        counterpartyName: name,
        counterpartyIco: ico && /^\d{8}$/.test(ico) ? ico : null,
        subject: asText(contract.value("contract.subject"), 200),
        signedOn: asDate(contract.value("contract.signed_on")),
        priceMinor: price !== null && price >= 0 ? Math.round(price * 100) : null,
        pricePeriod: asEnum(PRICE_PERIODS, contract.value("contract.price_period")),
        vatIncluded: asBool(contract.value("contract.vat_included")),
        startDate: asDate(contract.value("contract.start_date")),
        endDate,
        noticePeriod,
        autoRenewal,
        nextNoticeOn,
        reviewStatus: status,
        ...contract.source("contract.counterparty_name"),
      });
      if (nextNoticeOn) {
        out.obligations.push({
          entityKey: "contract:notice",
          source: "contract_notice",
          title: name,
          detail: null,
          dueOn: nextNoticeOn,
          visibility: "board",
          pageNo: contract.page("contract.notice_period"),
          reviewStatus: status,
        });
      }
      if (endDate) {
        out.obligations.push({
          entityKey: "contract:end",
          source: "contract_end",
          title: name,
          detail: null,
          dueOn: endDate,
          visibility: "board",
          pageNo: contract.page("contract.end_date"),
          reviewStatus: status,
        });
      }
    }
  }

  // ── inspection ──
  const inspection = entities.get("inspection");
  if (inspection?.hasKeys()) {
    const equipment = asEnum(EQUIPMENT, inspection.value("inspection.equipment"));
    const performedOn = asDate(inspection.value("inspection.performed_on"));
    const defects = [...entities].filter(([key, e]) => key.startsWith("defect:") && e.hasKeys());
    if (equipment && performedOn) {
      const nextDueOn = asDate(inspection.value("inspection.next_due_on"));
      const status = inspection.status();
      out.inspections.push({
        entityKey: "inspection",
        equipment,
        performedOn,
        result: asEnum(INSPECTION_RESULTS, inspection.value("inspection.result")) ?? "unknown",
        nextDueOn,
        inspectorName: asText(inspection.value("inspection.inspector_name"), 120),
        defectsCount: defects.length,
        reviewStatus: status,
        ...inspection.source("inspection.performed_on"),
      });
      if (nextDueOn) {
        out.obligations.push({
          entityKey: "inspection:due",
          source: "inspection_due",
          title: equipment,
          detail: null,
          dueOn: nextDueOn,
          // Owners learn when the next inspection is (access to flats); defects stay with the board.
          visibility: document.visibility === "owners" ? "owners" : "board",
          pageNo: inspection.page("inspection.next_due_on"),
          reviewStatus: inspection.status(inspection.fields(["inspection.next_due_on"])),
        });
      }
      for (const [key, defect] of defects) {
        const description = asText(defect.value("defect.description"), 600);
        const fixBy = asDate(defect.value("defect.fix_by"));
        if (!description || !fixBy) continue;
        out.obligations.push({
          entityKey: key,
          source: "defect_fix",
          title: description.slice(0, 200),
          detail: description.length > 200 ? description : null,
          dueOn: fixBy,
          visibility: "board",
          pageNo: defect.page("defect.fix_by"),
          reviewStatus: defect.status(),
        });
      }
    }
  }
  return out;
}

/** A field's value as stored, checked against its kind (for edits by the board). */
export function isValueOfKind(key: FieldKey, value: FieldValue): boolean {
  const spec = specOf(key);
  switch (spec.kind) {
    case "date":
      return asDate(value) !== null;
    case "money":
    case "share":
      return asNumber(value) !== null && (value as number) >= 0;
    case "integer":
      return asInt(value) !== null;
    case "period":
      return asPeriod(value) !== null;
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return typeof value === "string" && (spec.values ?? []).includes(value);
    case "token":
    case "verbatim":
    case "summary":
      return typeof value === "string" && value.trim().length > 0;
  }
}
