import { describe, expect, it } from "vitest";
import { matchItems } from "@/lib/highlight";

const PAGE = [
  "Domovní řád",
  "Čl. 4 Klid v domě",
  "Noční klid platí od 22:00 do 6:00 hodin.",
  "V této době je zakázáno vrtat.",
  "Čl. 5 Úklid",
  "SYNTETICKÝ DOKUMENT – vytvořeno pro demo",
];

describe("matchItems", () => {
  it("marks the items of a quote found whole, across spacing differences", () => {
    expect(matchItems(PAGE, "Noční klid platí od  22:00\ndo 6:00 hodin. V této době")).toEqual([
      2, 3,
    ]);
  });

  it("finds the body when the quote starts with text pdf.js orders elsewhere (M-1)", () => {
    const quote =
      "SYNTETICKÝ DOKUMENT – vytvořeno pro demo\nČl. 4 Klid v domě\nNoční klid platí od 22:00 do 6:00 hodin.";
    expect(matchItems(PAGE, quote)).toEqual(expect.arrayContaining([1, 2]));
  });

  it("returns nothing for an empty quote or text not on the page", () => {
    expect(matchItems(PAGE, "  ")).toEqual([]);
    expect(
      matchItems(PAGE, "Parkování ve dvoře je zakázáno pro všechna vozidla nájemníků."),
    ).toEqual([]);
  });
});
