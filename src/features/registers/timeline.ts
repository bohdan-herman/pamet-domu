import type { Equipment } from "@/lib/extraction";
import { daysUntil } from "@/lib/format";
import type { InspectionDto } from "@/server/dal/registers";

/** done, due later, due within 7 days (C§25 warning), overdue. */
export type Mark = "done" | "due" | "soon" | "overdue";

/** A due date this close is a warning (C§25). */
const SOON_DAYS = 7;

export interface TimelineRow {
  equipment: Equipment;
  latest: InspectionDto;
  overdue: boolean;
  /** `YYYY-MM` → the mark shown in that month (a due date wins over a done one). */
  marks: Partial<Record<string, Mark>>;
}

export interface Timeline {
  /** 24 months: the 12 before this one and the 12 from it. */
  months: string[];
  rows: TimelineRow[];
  byMonth: {
    month: string;
    events: { kind: Mark; equipment: Equipment; day: string; inspectionId: string }[];
  }[];
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(y, m - 1 + n, 1));
  return date.toISOString().slice(0, 7);
}

/**
 * The inspections calendar (04-screens § 9.3) from register rows, newest
 * first: per equipment the latest inspection, its next due date and the
 * dots of the 24-month window; for phones the same events by month.
 */
export function inspectionTimeline(rows: InspectionDto[], today: string): Timeline {
  const now = today.slice(0, 7);
  const months = Array.from({ length: 24 }, (_, i) => addMonths(now, i - 12));
  const inWindow = new Set(months);
  const latestOf = new Map<Equipment, InspectionDto>();
  for (const row of rows) if (!latestOf.has(row.equipment)) latestOf.set(row.equipment, row);

  const events: Timeline["byMonth"][number]["events"] = [];
  const result: TimelineRow[] = [];
  for (const [equipment, latest] of latestOf) {
    const marks: TimelineRow["marks"] = {};
    for (const row of rows.filter((r) => r.equipment === equipment)) {
      const month = row.performedOn.slice(0, 7);
      if (inWindow.has(month)) {
        marks[month] ??= "done";
        events.push({ kind: "done", equipment, day: row.performedOn, inspectionId: row.id });
      }
    }
    const overdue = latest.nextDueOn !== null && latest.nextDueOn < today;
    if (latest.nextDueOn) {
      const month = latest.nextDueOn.slice(0, 7);
      const kind: Mark = overdue
        ? "overdue"
        : daysUntil(today, latest.nextDueOn) <= SOON_DAYS
          ? "soon"
          : "due";
      // An overdue date before the window still shows, in this month.
      const shown = inWindow.has(month) ? month : overdue ? now : null;
      if (shown) {
        marks[shown] = kind;
        events.push({ kind, equipment, day: latest.nextDueOn, inspectionId: latest.id });
      }
    }
    result.push({ equipment, latest, overdue, marks });
  }

  const first = months[0] ?? now;
  const byMonth = new Map<string, Timeline["byMonth"][number]["events"]>();
  for (const event of events.sort((a, b) => a.day.localeCompare(b.day))) {
    const month =
      event.kind === "overdue" && event.day.slice(0, 7) < first ? now : event.day.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), event]);
  }
  return {
    months,
    rows: result.sort((a, b) => a.equipment.localeCompare(b.equipment)),
    byMonth: [...byMonth].map(([month, list]) => ({ month, events: list })),
  };
}
