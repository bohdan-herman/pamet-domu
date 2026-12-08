// M1 acceptance (US-01, US-02, US-03): sign up → create a building → add
// units → invite → redeem in a second browser → role change, and the
// second user cannot reach the first user's building by any URL.
import { expect, test } from "@playwright/test";
import { expectAccessible, person, signUp, watchConsole } from "./support";

test("a board member sets up a building and an owner joins by invite", async ({
  page,
  browser,
}) => {
  test.slow(); // two accounts, Turnstile twice
  const errors = watchConsole(page);
  const chair = person("Marek Hájek");

  // US-01: create the building
  await signUp(page, chair);
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Dům U Tří lip");
  await page.getByLabel(/^Obec/).fill("Brno");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dům U Tří lip" })).toBeVisible();
  const home = page.url();
  const buildingPath = new URL(home).pathname;
  await expectAccessible(page);

  // units in bulk, with a per-line error first
  await page.getByRole("link", { name: "Přidat jednotky" }).click();
  await page.getByLabel("Vložte řádky").fill("12; 3; 25/4850\n7; 2; 0,6 %");
  await page.getByRole("button", { name: "Přidat jednotky" }).click();
  await expect(page.getByText("Řádek 2: podíl musí být zlomek, např. 25/4850.")).toBeVisible();
  await page.getByLabel("Vložte řádky").fill("12; 3; 25/4850\n7; 2; 31/4850");
  await page.getByRole("button", { name: "Přidat jednotky" }).click();
  await expect(page.getByText("Přidány 2 jednotky.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "25/4 850" })).toBeVisible();
  await expectAccessible(page);

  // US-02: an invite for unit 12
  await page.goto(`${buildingPath}/settings/invites`);
  await page.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Jednotka").selectOption({ label: "12" });
  await sheet.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const code = (await sheet.getByTestId("invite-code").textContent())?.trim() ?? "";
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}$/);
  await expect(sheet.getByRole("img", { name: "QR kód pozvánky" })).toBeVisible();
  const link = (await sheet.getByText(/\/cs\/invite#/).textContent())?.trim() ?? "";
  expect(link.endsWith(`/cs/invite#${code}`)).toBe(true);
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Zavřít" }).first().click();
  await expect(page.getByRole("table")).toContainText("Platná"); // its own column on desktop, the meta line on phones

  // a second browser: the owner opens the QR link, signs up and joins
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const ownerErrors = watchConsole(owner);
  const jana = person("Jana Vlčková");
  await owner.goto(`/cs/invite#${code}`);
  await expect(
    owner.getByRole("heading", { name: "Pozvánka do domu Dům U Tří lip" }),
  ).toBeVisible();
  await expect(owner.getByText(/jednotka 12 · jako vlastník · platí do/)).toBeVisible();
  expect(new URL(owner.url()).hash).toBe(""); // the code left the address bar
  await expectAccessible(owner);
  await owner.getByRole("link", { name: "Vytvořit účet" }).click();
  await expect(owner).toHaveURL(/\/cs\/sign-up\?next=/);
  await signUp(owner, jana, owner.url());
  await expect(owner.getByRole("button", { name: "Připojit se k domu" })).toBeVisible();
  await owner.getByRole("button", { name: "Připojit se k domu" }).click();
  await expect(
    owner.getByText("Jste v domě Dům U Tří lip jako vlastník jednotky 12."),
  ).toBeVisible();
  await expect(
    owner.getByRole("heading", { name: "Výbor zatím nezveřejnil žádné dokumenty." }),
  ).toBeVisible();
  await expectAccessible(owner);

  // the invite is used up; owners cannot open board pages
  const ownerHome = new URL(owner.url()).pathname;
  for (const section of ["members", "invites"]) {
    const response = await owner.goto(`${ownerHome}/settings/${section}`);
    expect(response?.status()).toBe(404);
  }

  // US-03: the board promotes Jana and demotes her again
  await page.goto(`${buildingPath}/settings/members`);
  const janaRow = page.getByRole("row", { name: /Jana Vlčková/ });
  await expect(janaRow).toContainText("12");
  await expectAccessible(page);
  await janaRow.getByRole("button", { name: "Akce: Jana Vlčková" }).click();
  await page.getByRole("menuitem", { name: "Udělat členem výboru" }).click();
  await expect(janaRow).toContainText("Výbor");
  await janaRow.getByRole("button", { name: "Akce: Jana Vlčková" }).click();
  await page.getByRole("menuitem", { name: "Udělat vlastníkem" }).click();
  await expect(janaRow).toContainText("Vlastník");

  // the last board member cannot leave the board
  const self = page.getByRole("row", { name: /Marek Hájek/ });
  await self.getByRole("button", { name: "Akce: Marek Hájek" }).click();
  await expect(page.getByRole("menuitem", { name: "Odebrat z domu" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(page.getByText("V domě musí zůstat aspoň jeden člen výboru.")).toBeVisible();
  await page.keyboard.press("Escape");

  // revoking takes effect on Jana's next request (T10, web)
  await janaRow.getByRole("button", { name: "Akce: Jana Vlčková" }).click();
  await page.getByRole("menuitem", { name: "Odebrat z domu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Odebrat" }).click();
  await expect(janaRow).toContainText("Odebraný");
  const after = await owner.goto(ownerHome);
  expect(after?.status()).toBe(404);

  expect(errors).toEqual([]);
  expect(ownerErrors).toEqual([]);
  await ownerContext.close();
});

test("another account cannot reach a building by any URL", async ({ page, browser }) => {
  const chair = person("Chair");
  await signUp(page, chair);
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Soukromý dům");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Soukromý dům" })).toBeVisible();
  const buildingPath = new URL(page.url()).pathname;

  const context = await browser.newContext();
  const intruder = await context.newPage();
  await signUp(intruder, person("Intruder"));
  await expect(
    intruder.getByRole("heading", { name: "Zatím nejste v žádném domě." }),
  ).toBeVisible();
  for (const path of [
    "",
    "/settings",
    "/settings/members",
    "/settings/units",
    "/settings/invites",
  ]) {
    const response = await intruder.goto(`${buildingPath}${path}`);
    expect(response?.status(), path).toBe(404);
    await expect(
      intruder.getByRole("heading", { name: "Tuto stránku nelze zobrazit." }),
    ).toBeVisible();
    await expect(intruder.getByText("Soukromý dům")).toHaveCount(0);
  }
  // signed out, the same URLs ask for a sign-in instead of revealing anything
  const anonymous = await browser.newContext();
  const visitor = await anonymous.newPage();
  await visitor.goto(`${buildingPath}/settings/members`);
  await expect(visitor).toHaveURL(/\/cs\/sign-in\?next=/);
  await context.close();
  await anonymous.close();
});
