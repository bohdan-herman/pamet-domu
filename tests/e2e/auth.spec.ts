// M1.4: sign-in and sign-out with generic errors, Turnstile after repeated
// attempts on one account, and sessions that end server-side.
import { expect, test } from "@playwright/test";
import {
  expectAccessible,
  PASSWORD,
  person,
  signIn,
  signUp,
  waitForTurnstile,
  watchConsole,
} from "./support";

test("sign-in pages are accessible and keep the e-mail after an error", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/cs/sign-in");
  await expect(page).toHaveTitle(/^Přihlásit se\s– Paměť domu$/);
  await expectAccessible(page);
  await signIn(page, person("Nobody"), "wrong password!");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail nebo heslo nesedí.");
  await expect(page.getByLabel("E-mail")).not.toHaveValue("");
  await page.goto("/en/sign-up");
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test("Turnstile appears after three attempts on one account, then sign-in works", async ({
  page,
}) => {
  test.slow();
  const who = person("Petr Šimek");
  await signUp(page, who);
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
  await page.context().clearCookies();

  await page.goto("/cs/sign-in");
  for (let attempt = 1; attempt <= 3; attempt++) {
    await signIn(page, who, `wrong password ${attempt}`);
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail nebo heslo nesedí.");
    // React resets the form after the action; type the next attempt after that.
    await expect(page.getByLabel("Heslo", { exact: true })).toHaveValue("");
  }
  await signIn(page, who, "wrong password 4");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Pro jistotu ověříme, že nejste robot.",
  );
  await waitForTurnstile(page);
  await page.getByLabel("Heslo", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
});

test("sign-out ends the session on the server", async ({ page, context }) => {
  const who = person("Tomáš Beneš");
  await signUp(page, who);
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Dům k odhlášení");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dům k odhlášení");
  const stolen = await context.cookies();
  await page.goto(`${new URL(page.url()).pathname}/settings`);
  await page.getByRole("main").getByRole("button", { name: "Odhlásit se" }).click();
  await expect(page).toHaveURL(/\/cs$/);

  // replaying the old cookie no longer works: the session row is gone
  await context.addCookies(stolen);
  await page.goto("/cs/b");
  await expect(page).toHaveURL(/\/cs\/sign-in/);
});

test("session cookies are HttpOnly and SameSite=Lax", async ({ page, context }) => {
  await signUp(page, person("Cookie Check"));
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
  const session = (await context.cookies()).find((c) => c.name.endsWith("session_token"));
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax" });
});
