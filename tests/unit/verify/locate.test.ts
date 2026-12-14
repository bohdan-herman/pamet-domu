import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RawField } from "@/server/ai/schemas/extraction";
import { cleanQuote, PageIndex, verifyField, verifyFields } from "@/server/ai/verify";

const HEADER = "SYNTETICKÝ DOKUMENT – vytvořeno pro demo";
const page = (pageNo: number, body: string) => ({
  pageNo,
  text: `${HEADER}\n${body}\n${HEADER} · ${pageNo} / 3`,
});

const PAGES = [
  page(
    1,
    "Zápis ze shromáždění vlastníků\nkonaného dne 24. 5. 2023.\nUsnesení č. 4: Shromáždění schvaluje opravu střechy\nza 1.150.000,- Kč.",
  ),
  page(
    2,
    "Hlasování: pro 5 218 hlasů, proti 894, zdrželo se 300.\nUsnesení č. 4 bylo přijato.\nUsnesení č. 5: Shromáždění volí\nvýbor ve složení",
  ),
  page(
    3,
    "Hájek, Beneš, Navrátilová.\nZjištěné závady je nutné odstranit nejpozději do konce ledna 2027.",
  ),
];

const field = (over: Partial<RawField>): RawField => ({
  entityType: "resolution",
  entityKey: "resolution:4",
  fieldKey: "resolution.votes_for",
  value: 5218,
  quote: "Hlasování: pro 5 218 hlasů",
  page: 2,
  ...over,
});

describe("PageIndex.locate (architecture § 7.2)", () => {
  const index = new PageIndex(PAGES);

  it("finds an exact quote with offsets into the original text", () => {
    const location = index.locate("pro 5 218 hlasů", 2);
    expect(location).toMatchObject({ method: "exact", page: 2 });
    expect(location && index.slice(location)).toBe("pro 5 218 hlasů");
  });

  it("finds a quote that differs in whitespace, quotes and case", () => {
    const location = index.locate(
      "USNESENÍ Č. 4: Shromáždění schvaluje opravu střechy za 1.150.000,- Kč.",
      1,
    );
    expect(location?.method).toBe("normalized");
    expect(location && index.slice(location)).toContain("opravu střechy\nza 1.150.000,- Kč.");
  });

  it("relocates a quote the model put on the wrong page", () => {
    expect(index.locate("Usnesení č. 4 bylo přijato.", 1)).toMatchObject({
      method: "relocated",
      page: 2,
    });
  });

  it("finds a quote that runs across a page break, skipping the running header and footer", () => {
    const location = index.locate(
      "Usnesení č. 5: Shromáždění volí výbor ve složení Hájek, Beneš, Navrátilová.",
      2,
    );
    expect(location).toMatchObject({ method: "normalized", page: 2 });
  });

  it("does not find text that is not in the document, nor needles too short to mean anything", () => {
    expect(index.locate("Usnesení č. 4 nebylo přijato.", 2)).toBeNull();
    expect(index.locate("4", 2)).toBeNull();
  });

  it("strips wrapping quotation marks and ellipses before matching", () => {
    expect(cleanQuote("„…pro 5 218 hlasů…“")).toBe("pro 5 218 hlasů");
    expect(index.locate("„pro 5 218 hlasů“", 2)?.method).toBe("exact");
  });

  it("property: any substring of a page is found on that page", () => {
    const text = PAGES[1]?.text ?? "";
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: text.length - 12 }),
        fc.integer({ min: 12, max: 60 }),
        (start, length) => {
          const quote = text.slice(start, start + length);
          fc.pre(quote.trim().length >= 3);
          const location = index.locate(quote, 2);
          expect(location?.page).toBe(2);
        },
      ),
    );
  });
});

describe("verifyField", () => {
  const index = new PageIndex(PAGES);

  it("verifies a value its quote states", () => {
    expect(verifyField(field({}), index)).toMatchObject({
      verification: "verified_exact",
      detail: "quote_exact",
    });
  });

  it("keeps a value the quote contradicts unverified, with the location for review", () => {
    const result = verifyField(field({ value: 5281 }), index);
    expect(result).toMatchObject({ verification: "unverified", detail: "value_mismatch" });
    expect(result.location?.page).toBe(2);
  });

  it("keeps a field whose quote is not in the document unverified", () => {
    expect(verifyField(field({ quote: "pro 6 000 hlasů" }), index)).toMatchObject({
      verification: "unverified",
      detail: "quote_not_found",
      location: null,
    });
  });

  it("accepts a date derived from words as normalised", () => {
    const result = verifyField(
      field({
        entityType: "obligation",
        entityKey: "defect:1",
        fieldKey: "defect.fix_by",
        value: "2027-01-31",
        quote: "Zjištěné závady je nutné odstranit nejpozději do konce ledna 2027.",
        page: 3,
      }),
      index,
    );
    expect(result).toMatchObject({
      verification: "verified_normalized",
      detail: "date_from_words",
    });
  });

  it("requires a verbatim value to be text of the document", () => {
    const base = {
      fieldKey: "resolution.text" as const,
      quote: "Shromáždění schvaluje opravu střechy za 1.150.000,- Kč.",
      page: 1,
    };
    expect(verifyField(field({ ...base, value: base.quote }), index).verification).toBe(
      "verified_normalized",
    );
    expect(
      verifyField(field({ ...base, value: "Shromáždění schvaluje opravu fasády" }), index),
    ).toMatchObject({ verification: "unverified", detail: "value_mismatch" });
  });

  it("verifies a summary by its quote only and says so", () => {
    expect(
      verifyField(
        field({
          fieldKey: "resolution.title",
          value: "Oprava střechy",
          quote: "Usnesení č. 4: Shromáždění schvaluje opravu střechy",
          page: 1,
        }),
        index,
      ),
    ).toMatchObject({ verification: "verified_exact", detail: "judgement" });
  });

  it("verifyFields keeps order and length", () => {
    const fields = [field({}), field({ value: 1 }), field({ quote: "nic" })];
    expect(verifyFields(fields, PAGES).map((f) => f.verification)).toEqual([
      "verified_exact",
      "unverified",
      "unverified",
    ]);
  });
});
