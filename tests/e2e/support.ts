import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = "correct horse battery staple";

export interface Person {
  name: string;
  email: string;
}

export const person = (name: string): Person => ({
  name,
  email: `e2e-${randomUUID()}@test.invalid`,
});

/**
 * Console errors, which include CSP violations. A 404 is the answer some
 * tests ask for (forbidden pages), so the browser's note about it is not one.
 */
export function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" && !text.includes("status of 404")) errors.push(text);
  });
  return errors;
}

/**
 * Whether the current form renders Turnstile. Locally and in CI it does
 * (Cloudflare's always-pass test keys); the preview Worker runs
 * TURNSTILE_MODE=off until its real widget exists, and then the widget is
 * simply absent. The hidden token input is server-rendered with the widget.
 */
export async function turnstileOn(page: Page): Promise<boolean> {
  return (await page.locator('input[name="turnstileToken"]').count()) > 0;
}

/** Waits for the Turnstile token when the page has the widget (the test key passes by itself). */
export async function waitForTurnstile(page: Page) {
  if (!(await turnstileOn(page))) return;
  await expect(page.locator('input[name="turnstileToken"]')).toHaveValue(/.+/, { timeout: 20_000 });
}

/** Signs out from wherever the frame puts it: the sidebar, or the account menu. */
export async function signOut(page: Page) {
  const button = page.getByRole("button", { name: "Odhlásit se" });
  if (!(await button.isVisible())) await page.getByRole("button", { name: /^Účet:/ }).click();
  await button.click();
}

export async function signUp(page: Page, who: Person, path = "/cs/sign-up") {
  await page.goto(path);
  await page.getByLabel("Jméno a příjmení").fill(who.name);
  await page.getByLabel("E-mail").fill(who.email);
  await page.getByLabel("Heslo", { exact: true }).fill(PASSWORD);
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Vytvořit účet" }).click();
}

/** Submits and waits for the action's answer, so the next fill is not reset by it. */
export async function signIn(page: Page, who: Person, password = PASSWORD) {
  await page.getByLabel("E-mail").fill(who.email);
  await page.getByLabel("Heslo", { exact: true }).fill(password);
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/sign-in")),
    page.getByRole("button", { name: "Přihlásit se" }).click(),
  ]);
}

/**
 * Runs axe on the settled page. A client navigation streams the new
 * page's metadata after the page itself, so its title is wanted first (a
 * page without one still fails, here). Colour transitions (100 ms on
 * buttons when they change state) finish too, or axe samples a colour
 * halfway between the disabled and the enabled look and reports a
 * contrast that no one sees.
 */
export async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle(/\S/);
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 1_000)),
    ]),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .exclude("iframe") // the Turnstile challenge is Cloudflare's document
    .analyze();
  expect(results.violations).toEqual([]);
}
