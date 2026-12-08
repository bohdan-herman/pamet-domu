import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("landing", () => {
  for (const [locale, heading, lang] of [
    ["cs", "Co jsme si v domě odhlasovali – a kde to stojí.", "cs"],
    ["en", "What our building decided—and where it's written.", "en"],
  ] as const) {
    test(`/${locale} renders the localised page without CSP violations`, async ({ page }) => {
      const violations: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") violations.push(message.text());
      });

      await page.goto(`/${locale}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page).toHaveTitle("Paměť domu");
      await page.waitForLoadState("networkidle");
      expect(violations).toEqual([]);
    });

    test(`/${locale} has no axe violations (WCAG 2.2 AA)`, async ({ page }) => {
      await page.goto(`/${locale}`);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test("switches language through the footer link", async ({ page }) => {
    await page.goto("/cs");
    await page.getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test.describe("root redirect", () => {
  test("follows Accept-Language", async ({ request }) => {
    for (const [header, target] of [
      ["en-US,en;q=0.9", "/en"],
      ["cs-CZ,cs;q=0.9", "/cs"],
      ["de-DE", "/cs"],
    ] as const) {
      const response = await request.get("/", {
        headers: { "accept-language": header },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(target);
    }
  });
});

test.describe("not found", () => {
  test("unknown paths render the localised page with 404", async ({ page }) => {
    const response = await page.goto("/cs/neexistuje");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Tuto stránku nelze zobrazit.",
    );
  });
});
