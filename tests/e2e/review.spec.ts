// M4 acceptance (US-07, US-08, US-09): the board uploads the 2026 gas
// inspection report (a seed document that is not pre-filed), reviews what
// was extracted (gold labels stand in for Claude locally), and the next
// inspection appears as a deadline for owners while the defects stay with
// the board. Owners cannot open the review or the contracts register.
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { boardWithOwner } from "./building";
import { expectAccessible, watchConsole } from "./support";

const REPORT = fileURLToPath(
  new URL("../../seed-corpus/pdf/2026-revize-plynu.pdf", import.meta.url),
);

test("the board reviews an inspection report; owners see the next inspection", async ({
  page,
  browser,
}) => {
  test.slow();
  const errors = watchConsole(page);
  const { buildingPath, owner, context } = await boardWithOwner(page, browser);
  const drive = `${buildingPath}/documents`;

  await page.goto(drive);
  await page
    .getByRole("button", { name: /Nahrát (první )?dokument/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Nahrát dokument" });
  await dialog.locator('input[type="file"]').setInputFiles(REPORT);
  await dialog.getByRole("radio", { name: "Všichni vlastníci" }).check();
  await dialog.getByRole("button", { name: "Nahrát a zpracovat" }).click();
  await expect(page.getByText("Nahráno. Zpracování trvá obvykle do minuty.")).toBeVisible();
  await page.getByRole("link", { name: /revize-plynu/ }).click();
  await expect(page.getByRole("button", { name: "Zveřejnit" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Zveřejnit" }).click();

  // review: fields grouped by verification, with quotes and pages
  await page.getByRole("link", { name: "Zkontrolovat vytěžené údaje" }).click();
  await expect(page.getByRole("heading", { name: "Vytěžené údaje" })).toBeVisible();
  await expect(page.getByText("Ověřeno").first()).toBeVisible();
  await expect(page.getByText(/Claude je vypnutý/)).toBeVisible();
  await expectAccessible(page);

  // bulk confirm, then the rest one by one
  await page.getByRole("button", { name: /^Potvrdit \d+ ověřen/ }).click();
  await expect(page.getByText(/^Potvrzen[oy]? \d+ údaj/)).toBeVisible();
  const confirm = page.getByRole("button", { name: "Potvrdit", exact: true });
  while ((await confirm.count()) > 0) {
    await confirm.first().click();
    await expect(page.getByText("Údaj potvrzen.").first()).toBeVisible();
  }
  // one deadline is toasted by its title, several by their count (M8 m-9)
  await expect(
    page.getByText(/Přidán termín: Příští revize: Plyn|Přidán[oy]? \d+ termín/).first(),
  ).toBeVisible();

  // deadlines: the board sees the next inspection and the defects
  await page.goto(`${buildingPath}/deadlines`);
  await expect(page.getByText("Příští revize: Plyn")).toBeVisible();
  await expect(page.getByText(/Odstranit závadu:/).first()).toBeVisible();
  await expectAccessible(page);

  // the inspections register
  await page.goto(`${buildingPath}/registers/inspections`);
  // the timeline from 1024 px, the list grouped by month below (04-screens § 9)
  // (scoped to the calendar: the equipment filter lists "Plyn" as an option too)
  await expect(
    page.locator("section").getByText("Plyn").filter({ visible: true }).first(),
  ).toBeVisible();
  await expectAccessible(page);

  // owners: the next inspection only, and no review or contracts
  await owner.goto(`${buildingPath}/deadlines`);
  await expect(owner.getByText("Příští revize: Plyn")).toBeVisible();
  await expect(owner.getByText(/Odstranit závadu:/)).toHaveCount(0);
  await expect(owner.getByRole("button", { name: "Hotovo" })).toHaveCount(0);
  await expectAccessible(owner);
  expect((await owner.goto(`${buildingPath}/review`))?.status()).toBe(404);
  expect((await owner.goto(`${buildingPath}/registers/contracts`))?.status()).toBe(404);

  // the board marks the defect deadline done, with undo
  await page.goto(`${buildingPath}/deadlines`);
  await page.getByRole("button", { name: "Hotovo" }).first().click();
  await expect(page.getByText("Označeno jako hotové.")).toBeVisible();

  expect(errors).toEqual([]);
  await context.close();
});

test("the registers are one click away: sidebar on desktop, Více on phones", async ({
  page,
  browser,
  isMobile,
}) => {
  const { buildingPath, context } = await boardWithOwner(page, browser);
  await page.goto(buildingPath);
  const nav = page.getByRole("navigation", { name: "Hlavní navigace" }).locator("visible=true");
  if (isMobile) await nav.getByRole("link", { name: "Více" }).click();
  await page.getByRole("link", { name: "Usnesení" }).locator("visible=true").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Usnesení" })).toBeVisible();
  await expect(page.getByText("Usnesení vzniknou ze zápisů ze shromáždění.")).toBeVisible();
  await expectAccessible(page);
  await context.close();
});
