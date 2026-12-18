import { describe, expect, it } from "vitest";
import { inspectionTimeline } from "@/features/registers/timeline";
import type { InspectionDto } from "@/server/dal/registers";

const row = (
  id: string,
  equipment: InspectionDto["equipment"],
  performedOn: string,
  nextDueOn: string | null,
): InspectionDto => ({
  id,
  documentId: `d-${id}`,
  documentTitle: "x",
  equipment,
  performedOn,
  result: "pass",
  nextDueOn,
  defectsCount: 0,
  sourcePage: 1,
  reviewStatus: "confirmed",
});

describe("inspectionTimeline (04-screens § 9.3)", () => {
  const rows = [
    row("g2", "gas", "2025-11-18", "2026-11-18"),
    row("l1", "lift", "2026-03-02", "2027-03-02"),
    row("h1", "lightning_protection", "2022-11-26", "2026-11-26"),
  ];
  const timeline = inspectionTimeline(rows, "2026-12-08");

  it("spans the 12 months before this one and 12 from it", () => {
    expect(timeline.months).toHaveLength(24);
    expect(timeline.months[0]).toBe("2025-12");
    expect(timeline.months[12]).toBe("2026-12");
    expect(timeline.months[23]).toBe("2027-11");
  });

  it("marks done and due months, and overdue ones in danger", () => {
    const gas = timeline.rows.find((r) => r.equipment === "gas");
    expect(gas?.overdue).toBe(true);
    expect(gas?.marks["2026-11"]).toBe("overdue");
    const lift = timeline.rows.find((r) => r.equipment === "lift");
    expect(lift?.marks).toEqual({ "2026-03": "done", "2027-03": "due" });
  });

  it("shows an inspection performed before the window only by its due date", () => {
    const rod = timeline.rows.find((r) => r.equipment === "lightning_protection");
    expect(rod?.marks).toEqual({ "2026-11": "overdue" });
  });

  it("lists events by month for phones, in date order", () => {
    expect(timeline.byMonth.map((m) => m.month)).toEqual(["2026-03", "2026-11", "2027-03"]);
  });
});

describe("an unconfirmed report is never a fact (design review M8 N-4)", () => {
  const pending = {
    ...row("g3", "gas", "2026-11-12", "2029-11-12"),
    reviewStatus: "pending" as const,
  };
  const timeline = inspectionTimeline(
    [
      pending,
      row("g2", "gas", "2025-11-18", "2026-11-18"),
      { ...row("e1", "chimney", "2026-10-01", "2027-10-01"), reviewStatus: "pending" },
    ],
    "2026-12-08",
  );

  it("keeps last and next from the confirmed report and marks the pending one", () => {
    const gas = timeline.rows.find((r) => r.equipment === "gas");
    expect(gas?.latest?.id).toBe("g2");
    expect(gas?.pending?.id).toBe("g3");
    expect(gas?.overdue).toBe(true);
    expect(gas?.marks["2026-11"]).toBe("overdue");
    expect(timeline.byMonth.flatMap((m) => m.events).map((e) => [e.kind, e.inspectionId])).toEqual(
      expect.arrayContaining([
        ["pending", "g3"],
        ["overdue", "g2"],
      ]),
    );
  });

  it("an equipment with only a pending report has no facts, only the pending dot", () => {
    const chimney = timeline.rows.find((r) => r.equipment === "chimney");
    expect(chimney).toMatchObject({
      latest: null,
      overdue: false,
      marks: { "2026-10": "pending" },
    });
    expect(chimney?.pending?.id).toBe("e1");
  });
});
