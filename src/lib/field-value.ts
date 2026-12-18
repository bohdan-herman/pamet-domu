/**
 * The board's edit of an extracted value (04-screens § 8): what the input
 * shows and how it is read back. Inputs use the forms people type in the
 * Czech UI: `1 240 000,50` for money, `64,12` (per cent) for a share.
 * Pure and client-safe; the server parses again before saving.
 */
import {
  PERIOD_UNITS,
  specOf,
  type FieldKey,
  type FieldKind,
  type FieldValue,
  type Period,
} from "./extraction";

export type EditInput =
  | { type: "date" }
  | { type: "number"; decimals: boolean; suffix?: "Kč" | "%" }
  | { type: "period"; units: readonly string[] }
  | { type: "select"; values: readonly string[] }
  | { type: "boolean" }
  | { type: "text"; multiline: boolean };

/** Which control edits a field. */
export function editInputOf(key: FieldKey): EditInput {
  const spec = specOf(key);
  const kinds: Record<FieldKind, EditInput> = {
    date: { type: "date" },
    money: { type: "number", decimals: true, suffix: "Kč" },
    integer: { type: "number", decimals: false },
    share: { type: "number", decimals: true, suffix: "%" },
    period: { type: "period", units: PERIOD_UNITS },
    enum: { type: "select", values: spec.values ?? [] },
    boolean: { type: "boolean" },
    token: { type: "text", multiline: false },
    verbatim: {
      type: "text",
      multiline: key === "resolution.text" || key === "defect.description",
    },
    summary: { type: "text", multiline: true },
  };
  return kinds[spec.kind];
}

const czechNumber = (n: number, decimals: number) =>
  n
    .toFixed(decimals)
    .replace(/\.?0+$/, "")
    .replace(".", ",");

/** The value as the input shows it (`{ text, unit }`). */
export function toEditText(key: FieldKey, value: FieldValue): { text: string; unit?: string } {
  if (value === null) return { text: "" };
  const kind = specOf(key).kind;
  if (kind === "period" && typeof value === "object") {
    return { text: String(value.amount), unit: value.unit };
  }
  if (kind === "share" && typeof value === "number") return { text: czechNumber(value * 100, 2) };
  if (kind === "money" && typeof value === "number") return { text: czechNumber(value, 2) };
  return { text: String(value) };
}

const MAX_TEXT = 4000;

/** A Czech or plain number: spaces as grouping, comma or dot as decimals. */
function readNumber(text: string): number | null {
  const compact = text.replace(/[\s  ]/g, "").replace(/(Kč|CZK|%)$/i, "");
  if (!/^\d+([.,]\d+)?$/.test(compact)) return null;
  const n = Number(compact.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function readDate(text: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const date = new Date(`${text.trim()}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text.trim()
    ? null
    : text.trim();
}

/** The typed input back to a value, or null when it does not fit the kind. */
export function parseEditText(key: FieldKey, input: { text: string; unit?: string }): FieldValue {
  const spec = specOf(key);
  const text = input.text.trim();
  switch (spec.kind) {
    case "date":
      return readDate(text);
    case "money": {
      const n = readNumber(text);
      return n === null ? null : Math.round(n * 100) / 100;
    }
    case "integer": {
      const n = readNumber(text);
      return n !== null && Number.isInteger(n) ? n : null;
    }
    case "share": {
      const n = readNumber(text);
      return n === null || n > 100 ? null : Math.round(n * 100) / 10_000;
    }
    case "period": {
      const n = readNumber(text);
      const unit = PERIOD_UNITS.find((u) => u === input.unit);
      if (n === null || !Number.isInteger(n) || n <= 0 || !unit) return null;
      const period: Period = { amount: n, unit };
      return period;
    }
    case "enum":
      return (spec.values ?? []).includes(text) ? text : null;
    case "boolean":
      return text === "true" ? true : text === "false" ? false : null;
    case "token":
    case "verbatim":
    case "summary":
      return text.length > 0 && text.length <= MAX_TEXT ? text : null;
  }
}
