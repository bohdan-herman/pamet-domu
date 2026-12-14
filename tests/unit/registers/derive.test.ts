import { describe, expect, it } from "vitest";
import {
  deriveRegisters,
  isValueOfKind,
  noticeDeadline,
  type FieldRow,
} from "@/server/registers/derive";
import type { FieldValue, ReviewStatus } from "@/lib/extraction";

const field = (
  entityKey: string,
  fieldKey: string,
  value: unknown,
  reviewStatus: ReviewStatus = "pending",
  pageNo = 1,
): FieldRow => ({ entityKey, fieldKey, value, reviewStatus, pageNo, charStart: 0, charEnd: 5 });

const owners = { visibility: "owners" as const, documentDate: null };

describe("noticeDeadline", () => {
  it("subtracts months and keeps the day where the month has it", () => {
    expect(noticeDeadline("2027-03-31", { amount: 3, unit: "months" })).toBe("2026-12-31");
    expect(noticeDeadline("2027-05-31", { amount: 3, unit: "months" })).toBe("2027-02-28");
    expect(noticeDeadline("2028-05-31", { amount: 3, unit: "months" })).toBe("2028-02-29");
  });

  it("handles days and years", () => {
    expect(noticeDeadline("2027-01-10", { amount: 30, unit: "days" })).toBe("2026-12-11");
    expect(noticeDeadline("2027-03-31", { amount: 1, unit: "years" })).toBe("2026-03-31");
  });
});

describe("deriveRegisters: minutes", () => {
  const minutes = (status: ReviewStatus = "pending") => [
    field("meeting", "meeting.date", "2025-05-18", status),
    field("meeting", "meeting.total_votes", 10000, status),
    field("meeting", "meeting.present_share", 0.713, status),
    field("resolution:3", "resolution.number", "3", status),
    field("resolution:3", "resolution.title", "Oprava střechy", status),
    field("resolution:3", "resolution.text", "Shromáždění schvaluje opravu střechy.", status, 4),
    field("resolution:3", "resolution.outcome", "adopted", status),
    field("resolution:3", "resolution.votes_for", 5853, status),
    field("resolution:3", "resolution.topic", "renovations_and_alterations", status),
  ];

  it("builds one resolution per entity with the meeting's date and votes", () => {
    const { resolutions } = deriveRegisters(minutes(), owners);
    expect(resolutions).toEqual([
      expect.objectContaining({
        entityKey: "resolution:3",
        meetingDate: "2025-05-18",
        number: "3",
        outcome: "adopted",
        votesFor: 5853,
        totalVotes: 10000,
        presentShare: 0.713,
        topic: "renovations_and_alterations",
        reviewStatus: "pending",
        sourcePage: 4,
      }),
    ]);
  });

  it("is confirmed only when its fields and the meeting date are", () => {
    expect(deriveRegisters(minutes("confirmed"), owners).resolutions[0]?.reviewStatus).toBe(
      "confirmed",
    );
    const fields = minutes("confirmed").map((f) =>
      f.fieldKey === "meeting.date" ? { ...f, reviewStatus: "pending" as const } : f,
    );
    expect(deriveRegisters(fields, owners).resolutions[0]?.reviewStatus).toBe("pending");
  });

  it("drops a resolution whose key field is rejected, keeps it when another one is", () => {
    const rejectKey = minutes().map((f) =>
      f.fieldKey === "resolution.text" ? { ...f, reviewStatus: "rejected" as const } : f,
    );
    expect(deriveRegisters(rejectKey, owners).resolutions).toEqual([]);
    const rejectTopic = minutes().map((f) =>
      f.fieldKey === "resolution.topic" ? { ...f, reviewStatus: "rejected" as const } : f,
    );
    expect(deriveRegisters(rejectTopic, owners).resolutions[0]?.topic).toBe("other");
  });

  it("falls back to the document date and ignores malformed values", () => {
    const fields = minutes().filter((f) => f.entityKey !== "meeting");
    fields.push(field("resolution:3", "resolution.votes_against", "many"));
    const [row] = deriveRegisters(fields, {
      visibility: "owners",
      documentDate: "2025-05-20",
    }).resolutions;
    expect(row?.meetingDate).toBe("2025-05-20");
    expect(row?.votesAgainst).toBeNull();
    expect(row?.totalVotes).toBeNull();
  });
});

describe("deriveRegisters: contracts", () => {
  const contract = (renewal: boolean) => [
    field("contract", "contract.counterparty_name", "Čisté schody s.r.o."),
    field("contract", "contract.counterparty_ico", "28741633"),
    field("contract", "contract.price", 4850),
    field("contract", "contract.price_period", "monthly"),
    field("contract", "contract.end_date", "2027-03-31", "pending", 2),
    field("contract", "contract.notice_period", { amount: 3, unit: "months" }, "pending", 3),
    field("contract", "contract.auto_renewal", renewal),
  ];

  it("stores money in minor units and computes the notice deadline", () => {
    const { contracts, obligations } = deriveRegisters(contract(true), owners);
    expect(contracts[0]).toMatchObject({
      priceMinor: 485000,
      pricePeriod: "monthly",
      nextNoticeOn: "2026-12-31",
      counterpartyIco: "28741633",
    });
    expect(obligations).toEqual([
      expect.objectContaining({
        source: "contract_notice",
        dueOn: "2026-12-31",
        visibility: "board",
        pageNo: 3,
      }),
      expect.objectContaining({
        source: "contract_end",
        dueOn: "2027-03-31",
        visibility: "board",
        pageNo: 2,
      }),
    ]);
  });

  it("has no notice deadline without automatic renewal", () => {
    const { contracts, obligations } = deriveRegisters(contract(false), owners);
    expect(contracts[0]?.nextNoticeOn).toBeNull();
    expect(obligations.map((o) => o.source)).toEqual(["contract_end"]);
  });
});

describe("deriveRegisters: inspections", () => {
  const report = [
    field("inspection", "inspection.equipment", "gas", "confirmed"),
    field("inspection", "inspection.performed_on", "2025-11-18", "confirmed"),
    field("inspection", "inspection.result", "pass_with_defects", "confirmed"),
    field("inspection", "inspection.next_due_on", "2026-11-18", "confirmed", 2),
    field("defect:1", "defect.description", "Netěsnost na uzávěru v 3. NP"),
    field("defect:1", "defect.fix_by", "2027-01-31"),
  ];

  it("counts defects and creates the due and fix deadlines", () => {
    const { inspections, obligations } = deriveRegisters(report, owners);
    expect(inspections[0]).toMatchObject({
      equipment: "gas",
      defectsCount: 1,
      reviewStatus: "confirmed",
    });
    expect(obligations).toEqual([
      expect.objectContaining({
        source: "inspection_due",
        title: "gas",
        dueOn: "2026-11-18",
        visibility: "owners",
        reviewStatus: "confirmed",
      }),
      expect.objectContaining({
        source: "defect_fix",
        dueOn: "2027-01-31",
        visibility: "board",
        reviewStatus: "pending",
      }),
    ]);
  });

  it("keeps the next inspection from owners when the report is board-only", () => {
    const { obligations } = deriveRegisters(report, { visibility: "board", documentDate: null });
    expect(obligations.every((o) => o.visibility === "board")).toBe(true);
  });

  it("is deterministic (re-running gives the same rows)", () => {
    expect(deriveRegisters(report, owners)).toEqual(deriveRegisters([...report], owners));
  });
});

describe("isValueOfKind", () => {
  it.each([
    ["inspection.next_due_on", "2026-11-18", true],
    ["inspection.next_due_on", "18. 11. 2026", false],
    ["contract.price", 4850, true],
    ["contract.price", -1, false],
    ["contract.notice_period", { amount: 3, unit: "months" }, true],
    ["contract.notice_period", { amount: 3, unit: "weeks" }, false],
    ["resolution.outcome", "adopted", true],
    ["resolution.outcome", "maybe", false],
    ["contract.auto_renewal", true, true],
    ["resolution.title", " ", false],
  ] as const)("%s %j → %s", (key, value, ok) => {
    // A malformed value is the point of some rows: it arrives untyped from an edit.
    expect(isValueOfKind(key, value as FieldValue)).toBe(ok);
  });
});
