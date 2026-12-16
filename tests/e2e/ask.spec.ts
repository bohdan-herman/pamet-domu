// M3 acceptance (US-10, US-11, US-12) on the real Worker with Claude off
// (the stub model answers with citations, no cost): the owner of unit 12
// asks, the answer streams with source chips, a chip opens the source and
// then the cited page with the passage highlighted; a board-only document
// on the same topic never appears; a question her documents do not answer
// gets "not found" without a model call and goes to the board in one tap.
import { expect, test, type Page } from "@playwright/test";
import { boardWithOwner, upload } from "./building";
import { expectAccessible, watchConsole } from "./support";

const RULES = [
  "Cl. 14.3 Klimatizace na balkone",
  "Klimatizaci na balkone nebo lodzii lze umistit po predchozim pisemnem oznameni vyboru.",
  "Jednotka nesmi presahovat zabradli a kondenzat nesmi stekat po fasade.",
];
/**
 * The first answer of a new conversation navigates to the conversation's
 * URL once it is complete; the page has settled when the server-rendered
 * history lists it as the current one. A reader looks at the answer for
 * longer than that; the test waits for it before it reads or presses.
 */
const settled = (page: Page) =>
  expect(page.locator('#ask-history a[aria-current="page"]')).toBeAttached();

const MINUTES = [
  "Bod 3 Dluznici a klimatizace",
  "Seznam dluzniku je veden pod interni znackou KANARIK-VYBOR-7F3A.",
  "Klimatizace na balkone jednotky 31 je hlucna, vybor vyzve vlastnika.",
];

test("an owner asks, follows a citation and sends an unanswered question to the board", async ({
  page,
  browser,
}) => {
  test.slow();
  const errors = watchConsole(page);
  const { buildingPath, owner, context } = await boardWithOwner(page, browser);
  const drive = `${buildingPath}/documents`;
  await upload(page, drive, "Domovni rad 2023", "Všichni vlastníci", RULES);
  await page.getByRole("button", { name: "Zveřejnit" }).click();
  await expect(page.getByText(/Dokument zveřejněn/)).toBeVisible();
  await upload(page, drive, "Zapis vyboru listopad", "Jen výbor", MINUTES);

  // The empty state, then a question.
  await owner.goto(`${buildingPath}/ask`);
  await expect(owner.getByRole("heading", { name: "Zeptejte se na pravidla domu." })).toBeVisible();
  await expectAccessible(owner);
  await owner.getByRole("textbox", { name: "Otázka" }).fill("Můžu si dát klimatizaci na balkon?");
  await owner.getByRole("button", { name: "Odeslat otázku" }).click();

  // The stub says what it is and cites the owners' rules only.
  await expect(owner.getByText(/Toto není odpověď AI/)).toBeVisible({ timeout: 30_000 });
  await settled(owner);
  const chip = owner.getByRole("button", { name: /^Zdroj 1: Domovni rad 2023, strana 1/ });
  await expect(chip).toBeVisible();
  await expect(owner.getByText("Cituje dokumenty vašeho domu. Nejde o právní radu.")).toBeVisible();
  await expect(owner.getByText(/Zapis vyboru listopad|KANARIK/)).toHaveCount(0);
  await expectAccessible(owner);

  // Chip → source panel → the cited page, highlighted.
  await chip.click();
  await expect(owner.getByText(/Klimatizaci na balkone nebo lodzii/).first()).toBeVisible();
  await owner.getByRole("link", { name: "Otevřít celý dokument" }).click();
  await expect(owner).toHaveURL(/\/documents\/[0-9a-f-]{36}\?page=1&hl=\d+-\d+$/);
  await expect(owner.locator(".hl-box").first()).toBeAttached({ timeout: 20_000 });

  // Back to the answer, kept in the conversation.
  await owner.goBack();
  await expect(owner.getByText(/Toto není odpověď AI/)).toBeVisible();

  // Not found: no model call, then one tap to the board.
  await owner.getByRole("link", { name: "Nová otázka" }).click();
  // a fresh view replaces the conversation: type once it is there
  await expect(owner.getByRole("heading", { name: "Zeptejte se na pravidla domu." })).toBeVisible();
  await owner.getByRole("textbox", { name: "Otázka" }).fill("Jaké bude zítra počasí v Ostravě?");
  await owner.getByRole("button", { name: "Odeslat otázku" }).click();
  await expect(owner.getByText("Vaše dokumenty tohle neřeší.")).toBeVisible({ timeout: 30_000 });
  await settled(owner);
  await expect(owner.getByText("Tento dotaz se nezapočítal do denního limitu.")).toBeVisible();
  await expectAccessible(owner);
  // The escalation sheet (04-screens § 13): prefilled, sent once, then linked.
  await owner.getByRole("button", { name: "Zeptat se výboru" }).click();
  const sheet = owner.getByRole("dialog", { name: "Zeptat se výboru" });
  await expect(sheet.getByRole("textbox", { name: "Předmět" })).toHaveValue(
    "Jaké bude zítra počasí v Ostravě?",
  );
  await expect(sheet.getByRole("textbox", { name: "Zpráva" })).toHaveValue(
    /dokumenty na otázku neodpověděly/,
  );
  await expect(
    sheet.getByRole("checkbox", { name: /Přiložit odkaz na odpověď/ }),
  ).not.toBeChecked();
  await expectAccessible(owner);
  await sheet.getByRole("button", { name: "Odeslat výboru" }).click();
  await expect(
    owner.getByText("Dotaz odeslán výboru. Odpověď najdete v Požadavcích."),
  ).toBeVisible();
  await expect(owner.getByRole("link", { name: "Zobrazit požadavek" })).toBeVisible();

  expect(errors).toEqual([]);
  await context.close();
});

test("the board's answer may cite board-only documents, marked as such", async ({
  page,
  browser,
}) => {
  test.slow();
  const { buildingPath, context } = await boardWithOwner(page, browser);
  await upload(page, `${buildingPath}/documents`, "Zapis vyboru listopad", "Jen výbor", MINUTES);

  await page.goto(`${buildingPath}/ask`);
  await page.getByRole("textbox", { name: "Otázka" }).fill("Je klimatizace jednotky 31 hlučná?");
  await page.getByRole("button", { name: "Odeslat otázku" }).click();
  await expect(
    page.getByRole("button", { name: /^Zdroj 1: Zapis vyboru listopad, strana 1, jen pro výbor/ }),
  ).toBeVisible({ timeout: 30_000 });
  await settled(page);
  await expectAccessible(page);
  await context.close();
});
