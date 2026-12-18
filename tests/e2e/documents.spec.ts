// M2 acceptance (US-04, US-05, US-06): the board uploads a PDF, watches it
// through the stages, publishes it for all owners, and an owner reads it.
// A board-only document stays invisible to the owner by every URL: the
// page, the file stream and the status endpoint (threat T6).
import { expect, test } from "@playwright/test";
import { boardWithOwner, upload } from "./building";
import { expectAccessible, person, signUp, watchConsole } from "./support";

test("the board uploads, processes and publishes; an owner reads it", async ({ page, browser }) => {
  test.slow();
  const errors = watchConsole(page);
  const { buildingPath, owner, context } = await boardWithOwner(page, browser);
  const drive = `${buildingPath}/documents`;

  // first run: the empty drive explains the first step
  await page.goto(drive);
  await expect(
    page.getByRole("heading", { name: "Zatím tu nejsou žádné dokumenty" }),
  ).toBeVisible();
  await expectAccessible(page);

  const published = await upload(page, drive, "Stanovy SVJ 2024", "Všichni vlastníci");
  // Processing ends locally within seconds; a finished document shows one
  // line instead of the step bars (design review M8, M-5).
  await expect(page.getByText(/^Zpracováno\s/)).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);
  await page.getByRole("button", { name: "Zveřejnit" }).click();
  await expect(page.getByText("Dokument zveřejněn pro 2 jednotky.")).toBeVisible();

  const boardOnly = await upload(page, drive, "Nabidka dodavatele", "Jen výbor");
  const boardOnlyId = boardOnly.split("/").at(-1) ?? "";

  // the drive lists both for the board, with the audience marked
  await page.goto(drive);
  await expect(page.getByRole("link", { name: /Stanovy SVJ 2024/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Nabidka dodavatele/ })).toBeVisible();
  await expectAccessible(page);

  // the owner sees the published document and reads its pages
  await owner.goto(drive);
  await expect(owner.getByRole("link", { name: /Stanovy SVJ 2024/ })).toBeVisible();
  await expect(owner.getByRole("link", { name: /Nabidka dodavatele/ })).toHaveCount(0);
  await owner.getByRole("link", { name: /Stanovy SVJ 2024/ }).click();
  await expect(owner).toHaveURL(new RegExp(`${published}$`));
  await expect(owner.getByText("s. 1 z 2")).toBeVisible({ timeout: 20_000 });
  await expect(owner.getByRole("button", { name: "Zveřejnit" })).toHaveCount(0);
  await expectAccessible(owner);

  // ...and nothing of the board-only one, by any URL (T6)
  expect((await owner.goto(boardOnly))?.status()).toBe(404);
  const api = `/api${buildingPath.replace(/^\/cs/, "")}/documents/${boardOnlyId}`;
  expect((await owner.request.get(`${api}/file`)).status()).toBe(404);
  expect((await owner.request.get(`${api}/status`)).status()).toBe(404);

  expect(errors).toEqual([]);
  await context.close();
});

test("the upload dialog refuses a file that is not a PDF", async ({ page }) => {
  await signUp(page, person("Board"));
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Kontrola souborů");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kontrola souborů" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}/documents`);
  await page.getByRole("button", { name: "Nahrát první dokument" }).click();
  const dialog = page.getByRole("dialog", { name: "Nahrát dokument" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "stanovy.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("<html>not a pdf</html>"),
  });
  await expect(dialog.getByText("Tohle není PDF. Nahrajte soubor ve formátu PDF.")).toBeVisible();
});
