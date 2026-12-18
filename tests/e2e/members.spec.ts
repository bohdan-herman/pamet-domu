// M1 acceptance (US-01, US-02, US-03): sign up → create a building → add
// units → invite → redeem in a second browser → role change, and the
// second user cannot reach the first user's building by any URL.
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { expectAccessible, person, signUp, watchConsole } from "./support";

/** A new building with units 12 and 7, as its first board member. */
async function boardWithUnits(page: Page, name: string): Promise<string> {
  await signUp(page, person("Marek Hájek"));
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill(name);
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const buildingPath = new URL(page.url()).pathname;
  await page.goto(`${buildingPath}/settings/units`);
  await page.getByLabel("Vložte řádky").fill("12; 3; 25/4850\n7; 2; 31/4850");
  await page.getByRole("button", { name: "Přidat jednotky" }).click();
  await expect(page.getByText("Přidány 2 jednotky.")).toBeVisible();
  return buildingPath;
}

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
  await expect(page.getByText("součet podílů 56/4 850")).toBeVisible();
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
  const link = (await sheet.getByTestId("invite-link").textContent())?.trim() ?? "";
  expect(link).not.toMatch(/^https?:/); // shown without the scheme (review M1, m-14)
  expect(link.endsWith(`/cs/invite#${code}`)).toBe(true);
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Hotovo" }).click();
  // the state in words: a table column from 768 px, the row's last line on phones
  await expect(page.getByText("Platná", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(
    page
      .getByText(/^Vlastník · platí do .* · použito 0\/1$/)
      .or(page.getByRole("cell", { name: "0/1" }))
      .filter({ visible: true }),
  ).toBeVisible();

  // a second browser: the owner opens the QR link, signs up and joins
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const ownerErrors = watchConsole(owner);
  const jana = person("Jana Vlčková");
  await owner.goto(`/cs/invite#${code}`);
  // the building's own name is the heading (review M1, M-2)
  await expect(owner.getByRole("heading", { level: 1, name: "Dům U Tří lip" })).toBeVisible();
  await expect(owner.getByText(/^Vlastník jednotky\s12 · platí do /)).toBeVisible();
  expect(new URL(owner.url()).hash).toBe(""); // the code left the address bar
  await expectAccessible(owner);
  await owner.getByRole("link", { name: "Vytvořit účet" }).click();
  await expect(owner).toHaveURL(/\/cs\/sign-up\?next=/);
  await signUp(owner, jana, owner.url());
  await expect(owner.getByRole("button", { name: "Připojit se k domu" })).toBeVisible();
  await expect(owner.getByText(`Připojíte se jako Jana Vlčková (${jana.email}).`)).toBeVisible();
  await owner.getByRole("button", { name: "Připojit se k domu" }).click();
  await expect(owner.getByText("Vítejte. Jste vlastníkem jednotky 12.")).toBeVisible();
  await expect(owner).not.toHaveURL(/joined=1/); // a reload does not welcome again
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
  await expect(page.getByText("Jana Vlčková je teď člen výboru.")).toBeVisible(); // toast
  await janaRow.getByRole("button", { name: "Akce: Jana Vlčková" }).click();
  await page.getByRole("menuitem", { name: "Udělat vlastníkem" }).click();
  await expect(janaRow).toContainText("Vlastník");

  // the last board member cannot leave the board
  const self = page.getByRole("row", { name: /Marek Hájek/ });
  await self.getByRole("button", { name: "Akce: Marek Hájek" }).click();
  await expect(page.getByRole("menuitem", { name: "Opustit dům…" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(page.getByText("V domě musí zůstat aspoň jeden člen výboru.")).toBeVisible();
  await page.keyboard.press("Escape");

  // revoking takes effect on Jana's next request (T10, web)
  await janaRow.getByRole("button", { name: "Akce: Jana Vlčková" }).click();
  await page.getByRole("menuitem", { name: "Odebrat z domu…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Odebrat" }).click();
  await expect(janaRow).toContainText("Bez přístupu");
  await expect(page.getByText("Jana Vlčková už nemá přístup.")).toBeVisible();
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

test("the invite form explains its errors, revokes only after asking, and prints the sheet", async ({
  page,
}, testInfo) => {
  test.slow();
  const buildingPath = await boardWithUnits(
    page,
    "Společenství vlastníků jednotek Křižíkova 1234/56, Praha 8 – Karlín",
  );
  await page.goto(`${buildingPath}/settings/invites`);
  await page.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const sheet = page.getByRole("dialog");
  // the first field has focus; an owner invite needs a unit (review M1, m-1, m-3)
  await expect(sheet.getByRole("radio", { name: "Vlastník" })).toBeFocused();
  await sheet.getByLabel("Platnost ve dnech").fill("45");
  await sheet.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  await expect(sheet.getByText("Vyberte jednotku.")).toBeVisible();
  await expect(sheet.getByText("Platnost může být 1 až 30 dní.")).toBeVisible(); // M-4
  await expect(sheet.getByLabel("Platnost ve dnech")).toHaveAttribute("aria-invalid", "true");
  await expect(sheet.getByLabel("Jednotka")).toBeFocused();
  await sheet.getByLabel("Jednotka").selectOption({ label: "7" });
  await sheet.getByLabel("Platnost ve dnech").fill("14");
  await sheet.getByRole("button", { name: "Vytvořit pozvánku" }).click();
  const code = (await sheet.getByTestId("invite-code").textContent())?.trim() ?? "";

  if (testInfo.project.name === "desktop") {
    // M-6: the A5 sheet prints, from the top of the page, with the code on it
    const pdf = await page.pdf({ format: "A5" });
    const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), {
      mergePages: true,
    });
    expect(totalPages).toBe(1);
    expect(text.replace(/\s/g, "")).toContain(code); // letter-spacing reads as spaces
    expect(text).toContain("Jednotka 7");
    expect(text.replace(/\s+/g, " ")).toContain("Křižíkova 1234/56, Praha 8 – Karlín");
    expect(text).not.toContain("Pozvánka je hotová"); // the dialog itself is not printed
  }
  await sheet.getByRole("button", { name: "Hotovo" }).click();

  // revoking asks first; "Ponechat" keeps the invite
  const revoke = async () => {
    const button = page.getByRole("button", { name: "Zrušit pozvánku…" });
    if (await button.isVisible()) await button.click();
    else {
      await page.getByRole("button", { name: "Akce pozvánky: Jednotka 7" }).click();
      await page.getByRole("menuitem", { name: "Zrušit pozvánku…" }).click();
    }
    return page.getByRole("alertdialog", { name: "Zrušit pozvánku pro jednotku 7?" });
  };
  await (await revoke()).getByRole("button", { name: "Ponechat" }).click();
  await expect(page.getByText("Platná", { exact: true }).filter({ visible: true })).toBeVisible();
  await (await revoke()).getByRole("button", { name: "Zrušit pozvánku" }).click();
  await expect(page.getByText("Zrušená", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Pozvánka je zrušená.")).toBeVisible();

  // phones: no sideways scrolling even at 320 px (review M1, M-5)
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expectAccessible(page);
});

test("a wrong code stays in the field with its error", async ({ page }) => {
  await page.goto("/cs/invite#ABCD-EFGH-JKLM");
  const field = page.getByLabel("Kód pozvánky");
  await expect(field).toHaveValue("ABCD-EFGH-JKLM");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Kód nesedí. Zkontrolujte ho na pozvánce.")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
});
