// Shared steps of the document and Ask journeys: a building with a board
// member and the owner of unit 12, and uploads through the real dialog.
import { expect, type Browser, type Page } from "@playwright/test";
import { textPdf } from "../../scripts/lib/text-pdf.ts";
import { expectAccessible, person, signUp } from "./support";

/** A two-page text PDF; `body` replaces the default bylaws lines of page 1. */
export const pdf = (title: string, body?: string[]) =>
  Buffer.from(
    textPdf([
      [
        title,
        ...(body ?? [
          "Cl. 1 Zakladni ustanoveni",
          ...Array.from({ length: 30 }, (_, i) => `Bod ${i + 1} stanov spolecenstvi.`),
        ]),
      ],
      ["Cl. 2 Organy", "Shromazdeni vlastniku je nejvyssim organem spolecenstvi."],
    ]),
  );

/** A board member with a building, units 12 and 7, and the owner of unit 12 in her own context. */
export async function boardWithOwner(page: Page, browser: Browser) {
  await signUp(page, person("Marek Hájek"));
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Dům U Tří lip");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dům U Tří lip" })).toBeVisible();
  const buildingPath = new URL(page.url()).pathname;
  await page.goto(`${buildingPath}/settings/units`);
  await page.getByLabel("Vložte řádky").fill("12; 3; 25/4850\n7; 2; 31/4850");
  await page.getByRole("button", { name: "Přidat jednotky" }).click();
  await expect(page.getByText("Přidány 2 jednotky.")).toBeVisible();

  await page.goto(`${buildingPath}/settings/invites`);
  await page.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Jednotka").selectOption({ label: "12" });
  await sheet.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const code = (await sheet.getByTestId("invite-code").textContent())?.trim() ?? "";
  await sheet.getByRole("button", { name: "Hotovo" }).click();

  const context = await browser.newContext();
  const owner = await context.newPage();
  await owner.goto(`/cs/invite#${code}`);
  await owner.getByRole("link", { name: "Vytvořit účet" }).click();
  // a client-side navigation: read the address only once it has moved
  await expect(owner).toHaveURL(/\/cs\/sign-up\?next=/);
  await signUp(owner, person("Jana Vlčková"), owner.url());
  await owner.getByRole("button", { name: "Připojit se k domu" }).click();
  await expect(owner.getByText("Vítejte. Jste vlastníkem jednotky 12.")).toBeVisible();
  return { buildingPath, owner, context };
}

/** Uploads through the dialog and waits until the document waits for review; returns its path. */
export async function upload(
  page: Page,
  drive: string,
  title: string,
  audience: string,
  body?: string[],
) {
  await page.goto(drive);
  await page
    .getByRole("button", { name: /Nahrát (první )?dokument/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Nahrát dokument" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: `${title}.pdf`,
    mimeType: "application/pdf",
    buffer: pdf(title, body),
  });
  await dialog.getByRole("radio", { name: audience }).check();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Nahrát a zpracovat" }).click();
  await expect(page.getByText("Nahráno. Zpracování trvá obvykle do minuty.")).toBeVisible();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  // the tracker polls; the page refreshes once the document waits for review
  await expect(page.getByRole("button", { name: "Zveřejnit" })).toBeVisible({ timeout: 60_000 });
  return new URL(page.url()).pathname;
}
