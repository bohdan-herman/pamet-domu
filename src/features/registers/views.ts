import { daysUntil } from "@/lib/format";
import type { ContractDto } from "@/server/dal/registers";
import type { ContractSearch, InspectionSearch } from "./schemas";
import type { Timeline, TimelineRow } from "./timeline";

/**
 * Sorting and filtering of the registers (US-08 "sortable and filterable";
 * QA GAP-2). The DAL returns at most 500 rows of a building under
 * RLS; these pure views order and narrow what the page already holds.
 */

/** A notice date this close is a warning (04-screens § 9.2). */
export const NOTICE_WARN_DAYS = 60;

const byNullable = <T>(a: T | null, b: T | null, compare: (x: T, y: T) => number) =>
  a === null ? (b === null ? 0 : 1) : b === null ? -1 : compare(a, b);

const yearlyMinor = (c: ContractDto): number | null => {
  if (c.priceMinor === null) return null;
  const times = { one_off: 1, monthly: 12, quarterly: 4, yearly: 1 }[c.pricePeriod ?? "one_off"];
  return c.priceMinor * times;
};

export function viewContracts(
  rows: ContractDto[],
  search: ContractSearch,
  today: string,
): ContractDto[] {
  const shown = rows.filter((c) =>
    search.show === "notice_soon"
      ? c.nextNoticeOn !== null && daysUntil(today, c.nextNoticeOn) <= NOTICE_WARN_DAYS
      : search.show === "auto_renewal"
        ? c.autoRenewal === true
        : search.show === "pending"
          ? c.reviewStatus === "pending"
          : true,
  );
  const text = (a: string, b: string) => a.localeCompare(b, "cs");
  const compare: Record<
    NonNullable<ContractSearch["sort"]>,
    (a: ContractDto, b: ContractDto) => number
  > = {
    notice: (a, b) => byNullable(a.nextNoticeOn, b.nextNoticeOn, text),
    end: (a, b) => byNullable(a.endDate, b.endDate, text),
    supplier: (a, b) => text(a.counterpartyName, b.counterpartyName),
    // Highest yearly price first; unpriced last.
    price: (a, b) => byNullable(yearlyMinor(a), yearlyMinor(b), (x, y) => y - x),
  };
  const order = compare[search.sort ?? "notice"];
  // Stable ties: supplier, then id, so the order never depends on the heap.
  return [...shown].sort(
    (a, b) => order(a, b) || text(a.counterpartyName, b.counterpartyName) || text(a.id, b.id),
  );
}

export function viewInspections(timeline: Timeline, search: InspectionSearch): Timeline {
  const keep = (row: TimelineRow) =>
    (!search.equipment || row.equipment === search.equipment) &&
    (search.show === "overdue"
      ? row.overdue
      : search.show === "defects"
        ? (row.latest?.defectsCount ?? 0) > 0
        : true);
  const rows = timeline.rows.filter(keep);
  if (search.sort === "due") {
    rows.sort(
      (a, b) =>
        byNullable(a.latest?.nextDueOn ?? null, b.latest?.nextDueOn ?? null, (x, y) =>
          x.localeCompare(y),
        ) || a.equipment.localeCompare(b.equipment),
    );
  }
  const kept = new Set(rows.map((r) => r.equipment));
  const byMonth = timeline.byMonth
    .map(({ month, events }) => ({ month, events: events.filter((e) => kept.has(e.equipment)) }))
    .filter(({ events }) => events.length > 0);
  return { ...timeline, rows, byMonth };
}
