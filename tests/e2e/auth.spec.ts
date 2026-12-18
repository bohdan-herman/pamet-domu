// M1.4: sign-in and sign-out with generic errors, Turnstile after repeated
// attempts on one account, and sessions that end server-side; the public
// site leads in and out of the app (design review M1, B-1, M-1).
import { expect, test } from "@playwright/test";
import {
  expectAccessible,
  PASSWORD,
  person,
  signIn,
  signOut,
  signUp,
  turnstileOn,
  waitForTurnstile,
  watchConsole,
} from "./support";

test("sign-in pages are accessible and keep the e-mail after an error", async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto("/cs/sign-in");
  await expect(page).toHaveTitle(/^Přihlásit se\s–\sPaměť domu$/);
  await expectAccessible(page);
  await signIn(page, person("Nobody"), "wrong password!");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail nebo heslo nesedí.");
  await expect(page.getByLabel("E-mail")).not.toHaveValue("");
  await page.goto("/en/sign-up");
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test("after three failed attempts Turnstile is asked for (when enforced), then sign-in works", async ({
  page,
}) => {
  test.slow();
  const who = person("Petr Šimek");
  await page.goto("/cs/sign-up");
  const enforced = await turnstileOn(page);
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
  if (enforced) {
    // a step, not a failure: information, not an alert (review M1, m-11)
    await expect(page.getByText("Potvrďte ověření a přihlaste se znovu.")).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  } else {
    // preview without a widget: RL_AUTH alone guards sign-in
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail nebo heslo nesedí.");
  }
  await waitForTurnstile(page);
  await page.getByLabel("Heslo", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
});

test("sign-out ends the session on the server and lands on sign-in", async ({ page, context }) => {
  const who = person("Tomáš Beneš");
  await signUp(page, who);
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Dům k odhlášení");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dům k odhlášení");
  const stolen = await context.cookies();
  await signOut(page);
  await expect(page).toHaveURL(/\/cs\/sign-in\?signedOut=1$/);
  await expect(page.getByRole("status").filter({ hasText: "Odhlásili jste se." })).toBeVisible();

  // replaying the old cookie no longer works: the session row is gone
  await context.addCookies(stolen);
  await page.goto("/cs/b");
  await expect(page).toHaveURL(/\/cs\/sign-in/);
});

test("the public site leads into the app and shows who is signed in", async ({ page }) => {
  await page.goto("/cs");
  // the header's link (since M7 the landing's content links to sign-in too)
  await page.getByRole("banner").getByRole("link", { name: "Přihlásit se" }).click();
  await expect(page).toHaveURL(/\/cs\/sign-in$/);
  // the current page is not a link to itself
  await expect(page.getByRole("link", { name: "Přihlásit se" })).toHaveCount(0);

  const who = person("Eva Nováková");
  await signUp(page, who);
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
  await page.getByRole("button", { name: "Účet: Eva Nováková" }).click();
  await expect(page.getByText(who.email)).toBeVisible();
  await expect(page.getByRole("button", { name: "Odhlásit se" })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");

  await page.goto("/cs");
  await page.getByRole("link", { name: "Otevřít aplikaci" }).click();
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();

  const missing = await page.goto("/cs/does-not-exist");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("link", { name: "Zpět na přehled" })).toHaveAttribute(
    "href",
    "/cs/b",
  );
});

test("the language switch keeps the page and its query", async ({ page }) => {
  await page.goto("/cs/sign-in?next=/cs/invite");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fcs%2Finvite$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("session cookies are HttpOnly and SameSite=Lax", async ({ page, context }) => {
  await signUp(page, person("Cookie Check"));
  await expect(page.getByRole("heading", { name: "Zatím nejste v žádném domě." })).toBeVisible();
  const session = (await context.cookies()).find((c) => c.name.endsWith("session_token"));
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax" });
});
