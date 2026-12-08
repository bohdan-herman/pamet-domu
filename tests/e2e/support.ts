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

/** Cloudflare's test site key passes by itself; wait for its token. */
export async function waitForTurnstile(page: Page) {
  await expect(page.locator('input[name="turnstileToken"]')).toHaveValue(/.+/, { timeout: 20_000 });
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

export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .exclude("iframe") // the Turnstile challenge is Cloudflare's document
    .analyze();
  expect(results.violations).toEqual([]);
}
