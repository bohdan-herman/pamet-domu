// M7 acceptance (US-17) on the real Worker with Claude off: the landing's
// "Vyzkoušet demo" makes a private copy of the demo building and opens the
// persona picker; Jana asks the air-conditioning question and the model is
// given the owners' passages only; after switching to Marek the same
// question also reaches the board's minutes: same question, different
// evidence. The evidence is read in the permission lens ("Z čeho odpověď
// vychází"): the stub model cites its top three passages and fake
// embeddings rank by hash, so which passages get cited says nothing here.
// Needs the demo template in the database (`pnpm seed:demo`, CLAUDE.md).
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, watchConsole } from "./support";

const QUESTION = "Můžu si dát klimatizaci na balkon?";
const BOARD_MINUTES = /Zápis ze schůze výboru 3\.\s11\.\s2026/;

async function startDemo(page: Page) {
  await page.goto("/cs");
  await page.getByRole("button", { name: "Vyzkoušet demo" }).click();
  // Turnstile's test key hands over its token at once and the widget then
  // leaves the page, so the start is awaited by its result (the loading
  // line is asserted in landing.spec.ts, where the start never answers).
  await expect(page).toHaveURL(/\/cs\/demo\/[0-9a-f-]{36}$/, { timeout: 30_000 });
}

async function ask(page: Page, buildingPath: string) {
  await page.goto(`${buildingPath}/ask`);
  await page.getByRole("textbox", { name: "Otázka" }).fill(QUESTION);
  await page.getByRole("button", { name: "Odeslat otázku" }).click();
  await expect(page.getByRole("button", { name: /^Zdroj 1:/ })).toBeVisible({ timeout: 30_000 });
}

test("a visitor starts the demo, asks as Jana, switches to Marek and sees more evidence", async ({
  page,
}) => {
  test.slow();
  const errors = watchConsole(page);
  await startDemo(page);

  // The persona picker: Jana is the visitor already and the first row is focused.
  await expect(page.getByRole("heading", { level: 1, name: "Kým chcete být?" })).toBeVisible();
  await expect(page.getByText(/Demo · fiktivní dům · smaže se za 2[34]\sh/)).toBeVisible();
  const jana = page.getByRole("button", { name: /^Jana Vlčková/ });
  await expect(jana).toBeFocused();
  await expectAccessible(page);
  await jana.click();
  await expect(page).toHaveURL(/\/cs\/b\/[0-9a-f-]{36}$/);
  const buildingPath = new URL(page.url()).pathname;
  // The strip announces the persona for five seconds, then shows its text again.
  await expect(page.getByText("Teď jste Jana Vlčková – vlastnice jednotky 12.")).toBeVisible();
  await expect(page.getByText(/Demo · fiktivní dům/)).toBeVisible({ timeout: 10_000 });

  // Jana: the owners' passages, never the board's minutes.
  await ask(page, buildingPath);
  await page.getByRole("button", { name: "Z čeho odpověď vychází" }).click();
  await expect(page.getByText(/pro\svlastníky\sa\spro\sjednotku\s12/)).toBeVisible();
  await expect(page.getByText(BOARD_MINUTES)).toHaveCount(0);
  // On a phone the panel is a modal sheet over the strip: close it first.
  await page.getByRole("button", { name: "Zavřít panel" }).click();

  // Switch through the strip; the picker brings her back to Ask as Marek.
  await page.getByRole("link", { name: "Přepnout osobu" }).click();
  await page.getByRole("button", { name: /^Marek Hájek/ }).click();
  await expect(page).toHaveURL(new RegExp(`${buildingPath}/ask$`));
  await expect(page.getByText("Teď jste Marek Hájek – předseda výboru.")).toBeVisible();

  // Marek: same question, the board's minutes among the passages too.
  await ask(page, buildingPath);
  await page.getByRole("button", { name: "Z čeho odpověď vychází" }).click();
  await expect(page.getByText(/jen\spro\svýbor:\s\d+\sdokument/)).toBeVisible();
  await expect(page.getByText(BOARD_MINUTES).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a persona cannot open another demo copy", async ({ page, browser }) => {
  test.slow();
  await startDemo(page);
  const first = new URL(page.url()).pathname.split("/").pop();
  const other = await browser.newPage();
  await startDemo(other);
  const response = await other.goto(`/cs/b/${first}`);
  expect(response?.status()).toBe(404);
  await other.close();
});
