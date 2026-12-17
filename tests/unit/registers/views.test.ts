import { describe, expect, it } from "vitest";
import { inspectionTimeline } from "@/features/registers/timeline";
import { viewContracts, viewInspections } from "@/features/registers/views";
import type { ContractDto, InspectionDto } from "@/server/dal/registers";

const contract = (id: string, over: Partial<ContractDto>): ContractDto => ({
  id,
  documentId: `d-${id}`,
  counterpartyName: id,
  subject: null,
  priceMinor: null,
  pricePeriod: null,
  vatIncluded: null,
  startDate: null,
  endDate: null,
  noticePeriod: null,
  autoRenewal: null,
  nextNoticeOn: null,
  sourcePage: 1,
  reviewStatus: "confirmed",
  ...over,
});

const inspection = (
  id: string,
  equipment: InspectionDto["equipment"],
  performedOn: string,
  nextDueOn: string | null,
  defectsCount = 0,
): InspectionDto => ({
  id,
  documentId: `d-${id}`,
  documentTitle: "x",
  equipment,
  performedOn,
  result: defectsCount ? "pass_with_defects" : "pass",
  nextDueOn,
  defectsCount,
  sourcePage: 1,
  reviewStatus: "confirmed",
});

describe("viewContracts (US-08, QA GAP-2)", () => {
  const today = "2026-12-08";
  const rows = [
    contract("Úklid", { nextNoticeOn: "2027-06-30", priceMinor: 450_000, pricePeriod: "monthly" }),
    contract("Lift", {
      nextNoticeOn: "2027-01-15",
      autoRenewal: true,
      priceMinor: 3_000_000,
      pricePeriod: "yearly",
      endDate: "2028-01-01",
    }),
    contract("Energie", { reviewStatus: "pending", endDate: "2027-03-31" }),
  ];

  it("keeps the nearest notice date first by default, undated last", () => {
    expect(viewContracts(rows, {}, today).map((c) => c.id)).toEqual(["Lift", "Úklid", "Energie"]);
  });

  it("sorts by supplier, end date and yearly price", () => {
    expect(viewContracts(rows, { sort: "supplier" }, today).map((c) => c.id)).toEqual([
      "Energie",
      "Lift",
      "Úklid",
    ]);
    expect(viewContracts(rows, { sort: "end" }, today).map((c) => c.id)).toEqual([
      "Energie",
      "Lift",
      "Úklid",
    ]);
    // 4 500 Kč a month is 54 000 a year, more than 30 000 once a year.
    expect(viewContracts(rows, { sort: "price" }, today).map((c) => c.id)).toEqual([
      "Úklid",
      "Lift",
      "Energie",
    ]);
  });

  it("filters notice within 60 days, auto-renewal and pending review", () => {
    expect(viewContracts(rows, { show: "notice_soon" }, today).map((c) => c.id)).toEqual(["Lift"]);
    expect(viewContracts(rows, { show: "auto_renewal" }, today).map((c) => c.id)).toEqual(["Lift"]);
    expect(viewContracts(rows, { show: "pending" }, today).map((c) => c.id)).toEqual(["Energie"]);
  });
});

describe("viewInspections (US-08, QA GAP-2)", () => {
  const timeline = inspectionTimeline(
    [
      inspection("g", "gas", "2025-11-18", "2026-11-18", 2),
      inspection("l", "lift", "2026-03-02", "2027-03-02"),
      inspection("e", "electrical", "2024-12-10", "2026-12-12"),
    ],
    "2026-12-08",
  );

  it("marks a due date within seven days as soon, never as plain due", () => {
    expect(timeline.rows.find((r) => r.equipment === "electrical")?.marks["2026-12"]).toBe("soon");
  });

  it("filters by equipment, overdue and defects, and drops their month events", () => {
    const gas = viewInspections(timeline, { equipment: "gas" });
    expect(gas.rows.map((r) => r.equipment)).toEqual(["gas"]);
    expect(gas.byMonth.flatMap((m) => m.events).every((e) => e.equipment === "gas")).toBe(true);
    expect(viewInspections(timeline, { show: "overdue" }).rows.map((r) => r.equipment)).toEqual([
      "gas",
    ]);
    expect(viewInspections(timeline, { show: "defects" }).rows.map((r) => r.equipment)).toEqual([
      "gas",
    ]);
  });

  it("sorts by the next due date", () => {
    expect(viewInspections(timeline, { sort: "due" }).rows.map((r) => r.equipment)).toEqual([
      "gas",
      "electrical",
      "lift",
    ]);
  });
});
