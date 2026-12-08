import type { UnitInput } from "@/server/dal/units";

/**
 * Bulk unit input (04-screens § 14): one unit per line, "label; floor; share",
 * e.g. "12; 3; 25/4850" or "12;; 25/4 850". Semicolons or tabs (pasted from
 * a spreadsheet). Shares stay exact integer fractions, never floats.
 */
export type LineProblem = "format" | "label" | "floor" | "share" | "duplicate";
export type ParseResult =
  | { ok: true; units: UnitInput[] }
  | { ok: false; problems: { line: number; problem: LineProblem; label?: string }[] }
  | { ok: false; tooMany: true }
  | { ok: false; empty: true };

export const MAX_UNITS_PER_PASTE = 500;
const INTEGER_SPACES = /[\s  ]/g;

function parseShare(text: string): [number, number] | null {
  const match = /^(\d+)\/(\d+)$/.exec(text.replace(INTEGER_SPACES, ""));
  if (!match) return null;
  const [numerator, denominator] = [Number(match[1]), Number(match[2])];
  const ok =
    Number.isSafeInteger(denominator) &&
    denominator <= 2_147_483_647 &&
    numerator > 0 &&
    numerator <= denominator;
  return ok ? [numerator, denominator] : null;
}

export function parseUnitLines(text: string): ParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((raw, index) => ({ raw: raw.trim(), line: index + 1 }))
    .filter((l) => l.raw !== "");
  if (lines.length === 0) return { ok: false, empty: true };
  if (lines.length > MAX_UNITS_PER_PASTE) return { ok: false, tooMany: true };

  const units: UnitInput[] = [];
  const problems: { line: number; problem: LineProblem; label?: string }[] = [];
  const seen = new Set<string>();
  for (const { raw, line } of lines) {
    const cells = raw.split(/[;\t]/).map((c) => c.trim());
    if (cells.length !== 3) {
      problems.push({ line, problem: "format" });
      continue;
    }
    const [label = "", floorText = "", shareText = ""] = cells;
    if (label === "" || label.length > 20) {
      problems.push({ line, problem: "label" });
      continue;
    }
    if (seen.has(label)) {
      problems.push({ line, problem: "duplicate", label });
      continue;
    }
    seen.add(label);
    const floor = floorText === "" ? null : Number(floorText);
    if (floor !== null && (!/^-?\d+$/.test(floorText) || floor < -10 || floor > 200)) {
      problems.push({ line, problem: "floor" });
      continue;
    }
    const share = parseShare(shareText);
    if (!share) {
      problems.push({ line, problem: "share" });
      continue;
    }
    units.push({ label, floor, shareNumerator: share[0], shareDenominator: share[1] });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, units };
}
