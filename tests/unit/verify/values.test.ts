import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  checkDate,
  checkInteger,
  checkKeyword,
  checkMoney,
  checkPeriod,
  checkShare,
  checkToken,
  datesIn,
  numbersIn,
  periodsIn,
} from "@/server/ai/verify/values";

/** Writes an integer the Czech way: groups of three separated by a space. */
const czechGrouped = (n: number, sep = " ") => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);

describe("Czech numbers", () => {
  it("reads grouped thousands, decimal commas and the ,- suffix", () => {
    expect(numbersIn("pro 5 218 hlasů")).toContain(5218);
    expect(numbersIn("cena 1.250.000,- Kč")).toContain(1_250_000);
    expect(numbersIn("4.850,- Kč měsíčně")).toContain(4850);
    expect(numbersIn("zůstatek 1 562 318,70 Kč")).toContain(1_562_318.7);
    expect(numbersIn("64,12 %")).toContain(64.12);
    expect(numbersIn("3 200 Kč")).toContain(3200);
  });

  it("checks integers and money against the quote", () => {
    expect(checkInteger(894, "proti 894, zdrželo se 300")).toBe("match");
    expect(checkInteger(895, "proti 894, zdrželo se 300")).toBe("mismatch");
    expect(checkMoney(3200, "3 200 Kč bez DPH za výtah a měsíc")).toBe("match");
    expect(checkMoney(1_240_000, "náklady 1,24 mil. Kč")).toBe("match");
    expect(checkMoney(4800, "4.850,- Kč měsíčně")).toBe("mismatch");
  });

  it("checks shares written as percentages or as votes of all votes", () => {
    expect(checkShare(0.6412, "přítomno 64,12 % všech hlasů")).toBe("match");
    expect(checkShare(0.6105, "6 105 hlasů z celkového počtu 10 000")).toBe("match");
    expect(checkShare(0.5, "přítomno 64,12 % všech hlasů")).toBe("mismatch");
  });

  it("property: any integer written with any Czech grouping is read back", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 99_999_999 }),
        fc.constantFrom(" ", " ", "."),
        fc.constantFrom("", ",-", " Kč", ",- Kč"),
        (n, sep, suffix) => {
          const text = `částka ${czechGrouped(n, sep)}${suffix} celkem`;
          expect(numbersIn(text)).toContain(n);
          expect(checkInteger(n, text)).toBe("match");
        },
      ),
    );
  });

  it("property: amounts with haléře survive the decimal comma", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9_999_999 }),
        fc.integer({ min: 0, max: 99 }),
        (n, h) => {
          const text = `${czechGrouped(n)},${String(h).padStart(2, "0")} Kč`;
          expect(checkMoney(n + h / 100, text)).toBe("match");
        },
      ),
    );
  });
});

describe("Czech dates", () => {
  it("reads numeric, ISO and word-month dates", () => {
    const isos = (text: string) => datesIn(text).map((d) => d.iso);
    expect(isos("dne 12. 11. 2026")).toEqual(["2026-11-12"]);
    expect(isos("dne 12.11.2026")).toEqual(["2026-11-12"]);
    expect(isos("2026-11-12")).toEqual(["2026-11-12"]);
    expect(isos("V Brně dne 15. prosince 2025")).toEqual(["2025-12-15"]);
    expect(isos("konané 24. května 2023")).toEqual(["2023-05-24"]);
    expect(isos("31. 2. 2026")).toEqual([]); // no such day
  });

  it("derives the last day from 'do konce …' and marks it as derived", () => {
    expect(datesIn("odstranit nejpozději do konce ledna 2027.")).toEqual([
      { iso: "2027-01-31", derived: true },
    ]);
    expect(datesIn("do konce února 2028")[0]?.iso).toBe("2028-02-29");
    expect(datesIn("do konce roku 2026")[0]?.iso).toBe("2026-12-31");
    expect(checkDate("2027-01-31", "nejpozději do konce ledna 2027")).toBe("match_words");
    expect(checkDate("2027-01-31", "do 31. 1. 2027")).toBe("match");
    expect(checkDate("2027-02-28", "nejpozději do konce ledna 2027")).toBe("mismatch");
  });

  it("property: every valid date written d. m. yyyy is read back exactly", () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date("1990-01-01"), max: new Date("2099-12-31"), noInvalidDate: true }),
        fc.constantFrom(". ", "."),
        (date, sep) => {
          const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
          const iso = date.toISOString().slice(0, 10);
          expect(checkDate(iso, `ze dne ${d}${sep}${m}${sep}${y}`)).toBe("match");
        },
      ),
    );
  });
});

describe("notice periods", () => {
  it("reads digits, number words and compounds", () => {
    expect(periodsIn("výpovědní lhůta činí 3 měsíce")).toContainEqual({
      amount: 3,
      unit: "months",
    });
    expect(periodsIn("tříměsíční výpovědní lhůta")).toContainEqual({ amount: 3, unit: "months" });
    expect(periodsIn("ve lhůtě 30 dnů")).toContainEqual({ amount: 30, unit: "days" });
    expect(periodsIn("o jeden rok")).toContainEqual({ amount: 1, unit: "years" });
    expect(periodsIn("dvouměsíční")).toContainEqual({ amount: 2, unit: "months" });
  });

  it("checks a period against its quote", () => {
    expect(checkPeriod({ amount: 3, unit: "months" }, "nejméně 3 měsíce před koncem")).toBe(
      "match",
    );
    expect(checkPeriod({ amount: 6, unit: "months" }, "nejméně 3 měsíce před koncem")).toBe(
      "mismatch",
    );
  });
});

describe("tokens and keywords", () => {
  it("finds a resolution number and an IČO as whole tokens", () => {
    expect(checkToken("4", "Usnesení č. 4: Shromáždění schvaluje")).toBe("match");
    expect(checkToken("4", "Usnesení č. 14: Shromáždění schvaluje")).toBe("mismatch");
    expect(checkToken("29615739", "IČO: 296 15 739")).toBe("match");
  });

  it("reads outcomes, equipment, results, periods and booleans", () => {
    expect(checkKeyword("resolution.outcome", "adopted", "Usnesení č. 4 bylo přijato.")).toBe(
      "match",
    );
    expect(checkKeyword("resolution.outcome", "adopted", "Usnesení č. 7 nebylo přijato.")).toBe(
      "mismatch",
    );
    expect(checkKeyword("inspection.equipment", "gas", "Zpráva o revizi plynového zařízení")).toBe(
      "match",
    );
    expect(
      checkKeyword(
        "inspection.result",
        "pass_with_defects",
        "Zařízení je schopno bezpečného provozu za předpokladu odstranění zjištěných závad.",
      ),
    ).toBe("match");
    expect(checkKeyword("inspection.result", "pass", "Nebyly zjištěny žádné závady.")).toBe(
      "match",
    );
    expect(checkKeyword("contract.price_period", "monthly", "4.850,- Kč měsíčně bez DPH")).toBe(
      "match",
    );
    expect(checkKeyword("contract.vat_included", false, "4.850,- Kč měsíčně bez DPH")).toBe(
      "match",
    );
    expect(checkKeyword("contract.vat_included", true, "4.850,- Kč měsíčně bez DPH")).toBe(
      "mismatch",
    );
    expect(checkKeyword("resolution.topic", "pets", "Chov psů v domě")).toBe("judgement");
  });
});
