// M7 acceptance (US-17) on the real Worker with Claude off: the landing's
// "Vyzkoušet demo" makes a private copy of the demo building and opens the
// persona picker; Jana asks the air-conditioning question and gets the
// owners' sources only; after switching to Marek the same question also
// cites the board's minutes: same question, different evidence. Needs the
// demo template in the database (`pnpm seed:demo`, CLAUDE.md).
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, waitForTurnstile, watchConsole } from "./support";

const QUESTION = "Můžu si dát klimatizaci na balkon?";
const BOARD_MINUTES = /Zápis ze schůze výboru 3\.\s11\.\s2026/;

async function startDemo(page: Page) {
  await page.goto("/cs");
  await page.getByRole("button", { name: "Vyzkoušet demo" }).click();
  await waitForTurnstile(page);
  await expect(page.getByText("Připravujeme vaši kopii domu…")).toBeVisible();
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
  await expect(page.getByText(/Demo · fiktivní dům/)).toBeVisible();

  // Jana: the owners' sources, never the board's minutes.
  await ask(page, buildingPath);
  await expect(page.getByText(BOARD_MINUTES)).toHaveCount(0);
  const janaSources = await page.getByRole("button", { name: /^Zdroj \d+:/ }).count();

  // Switch through the strip; the picker brings her back to Ask as Marek.
  await page.getByRole("link", { name: "Přepnout osobu" }).click();
  await page.getByRole("button", { name: /^Marek Hájek/ }).click();
  await expect(page).toHaveURL(new RegExp(`${buildingPath}/ask$`));
  await expect(page.getByText("Teď jste Marek Hájek (výbor).")).toBeVisible();

  // Marek: same question, the board's minutes among the sources too.
  await ask(page, buildingPath);
  await expect(page.getByRole("button", { name: BOARD_MINUTES }).first()).toBeVisible();
  expect(await page.getByRole("button", { name: /^Zdroj \d+:/ }).count()).toBeGreaterThan(
    janaSources,
  );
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
