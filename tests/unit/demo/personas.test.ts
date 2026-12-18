import { describe, expect, it } from "vitest";
import { demoHoursLeft, personaOf, personaTarget } from "@/lib/demo";
import { mapTemplateMembers } from "@/server/demo/personas";

const marek = { userId: "m", role: "board" as const, unitLabels: [] };
const jana = { userId: "j", role: "owner" as const, unitLabels: ["12"] };
const petr = { userId: "p", role: "owner" as const, unitLabels: ["7"] };

describe("mapTemplateMembers", () => {
  it("maps the template's three members to the three personas", () => {
    expect(mapTemplateMembers([petr, marek, jana])).toEqual([
      { key: "jana", templateUserId: "j" },
      { key: "petr", templateUserId: "p" },
      { key: "marek", templateUserId: "m" },
    ]);
  });

  it("lets a persona's owner hold more units than the named one (a cellar, a garage)", () => {
    expect(mapTemplateMembers([marek, { ...jana, unitLabels: ["12", "G3"] }, petr])).not.toBeNull();
  });

  it("refuses a template that does not fit: missing, extra or ambiguous members", () => {
    expect(mapTemplateMembers([marek, jana])).toBeNull();
    expect(mapTemplateMembers([marek, jana, petr, { ...petr, userId: "x" }])).toBeNull();
    expect(mapTemplateMembers([{ ...marek, unitLabels: ["1"] }, jana, petr])).toBeNull();
  });
});

describe("demoHoursLeft", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  it("rounds up to whole hours and stops at zero", () => {
    expect(demoHoursLeft(new Date("2026-12-16T10:00:00Z"), now)).toBe(24);
    expect(demoHoursLeft(new Date("2026-12-16T09:00:01Z"), now)).toBe(24);
    expect(demoHoursLeft(new Date("2026-12-16T09:00:00Z"), now)).toBe(23);
    expect(demoHoursLeft(new Date("2026-12-15T10:00:01Z"), now)).toBe(1);
    expect(demoHoursLeft(now, now)).toBe(0);
    expect(demoHoursLeft(new Date("2026-12-15T09:00:00Z"), now)).toBe(0);
  });
});

describe("personaOf", () => {
  it("finds the user's persona in the copy", () => {
    const copy = { expiresAt: new Date(), personas: [{ key: "petr" as const, userId: "u" }] };
    expect(personaOf(copy, "u")).toBe("petr");
    expect(personaOf(copy, "other")).toBeNull();
  });
});

describe("personaTarget", () => {
  const base = "/cs/b/0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11";
  it("keeps the page when the new persona may see it", () => {
    expect(personaTarget(`${base}/ask`, base, "owner")).toBe(`${base}/ask`);
    expect(personaTarget(`${base}/review`, base, "board")).toBe(`${base}/review`);
  });

  it("sends an owner home from a board-only page, and everyone home from the picker", () => {
    expect(personaTarget(`${base}/review`, base, "owner")).toBe(base);
    expect(personaTarget(`${base}/settings/members`, base, "owner")).toBe(base);
    expect(personaTarget(`${base}/demo`, base, "board")).toBe(base);
  });

  it("opens the list instead of an item that may be the previous persona's", () => {
    const item = "8a0f5a8e-1d7b-4c47-9a8e-0e0b7f6f1c22";
    expect(personaTarget(`${base}/ask/${item}`, base, "board")).toBe(`${base}/ask`);
    expect(personaTarget(`${base}/inbox/${item}`, base, "owner")).toBe(`${base}/inbox`);
    expect(personaTarget(`${base}/review/${item}`, base, "owner")).toBe(base);
  });

  it("never leaves the building", () => {
    expect(personaTarget("/cs/b/another/ask", base, "board")).toBe(base);
    expect(personaTarget(`${base}-evil/ask`, base, "board")).toBe(base);
  });
});
