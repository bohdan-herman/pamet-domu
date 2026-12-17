import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("landing", () => {
  for (const [locale, heading, lang, title] of [
    [
      "cs",
      "Co jsme si v domě odhlasovali – a kde to stojí.",
      "cs",
      /^Paměť domu\s–\sco dům odhlasoval a\skde to stojí$/,
    ],
    [
      "en",
      "What our building decided\u2060—and where it’s written.",
      "en",
      /^Paměť domu – what the building decided and where it’s written$/,
    ],
  ] as const) {
    test(`/${locale} renders the localised page without CSP violations`, async ({ page }) => {
      const violations: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") violations.push(message.text());
      });

      await page.goto(`/${locale}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page).toHaveTitle(title);
      await expect(page.getByRole("link", { name: "Paměť domu" })).toHaveClass(/font-serif/);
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

test.describe("landing content (M7.4)", () => {
  test("the how-it-works link points at the section it names", async ({ page }) => {
    await page.goto("/cs");
    const link = page.getByRole("link", { name: "Jak to funguje" });
    await expect(link).toHaveAttribute("href", "#how");
    await expect(page.locator("#how").getByRole("heading", { level: 2 })).toHaveText(
      "Jak to funguje",
    );
    await link.click();
    await expect(page.locator("#how")).toBeInViewport();
  });

  test("states the honesty notes and shows the board-only source to Marek only", async ({
    page,
  }) => {
    await page.goto("/en");
    await expect(page.getByText(/The demo building is fictional/)).toBeVisible();
    await expect(page.getByText(/they are not legal advice/)).toBeVisible();
    await expect(page.getByText(/deleted after 24\shours, together with/)).toBeVisible();
    await expect(page.getByText("Board only", { exact: true })).toHaveCount(1);
  });

  test("the demo button comes back after a back/forward-cache restore", async ({ page }) => {
    // The start never answers: the page is left mid-start, as when the
    // visitor navigates away and comes back through the back button.
    await page.route("**/api/demo/start", () => undefined);
    await page.goto("/cs");
    const button = page.getByRole("button", { name: "Vyzkoušet demo" });
    await button.click();
    // the widget leaves once its token starts the copy: wait for the start itself
    await expect(page.getByText("Připravujeme vaši kopii domu…")).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await expect(page.getByRole("button", { name: "Vyzkoušet demo" })).not.toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(page.getByText("Připravujeme vaši kopii domu…")).toHaveCount(0);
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
  test("unknown paths render the localised page with 404 inside the chrome", async ({ page }) => {
    const response = await page.goto("/en/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page can’t be shown.");
    await expect(page).toHaveTitle("Page can’t be shown – Paměť domu");
    await expect(page.getByRole("link", { name: "Back to the home page" })).toHaveAttribute(
      "href",
      "/en",
    );
    await expect(page.getByRole("link", { name: "Paměť domu" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Čeština" })).toBeVisible();
  });
});

test.describe("app icon", () => {
  test("is served at the conventional paths and linked from pages", async ({ page, request }) => {
    for (const [path, type] of [
      ["/favicon.ico", "icon"],
      ["/icon.svg", "image/svg+xml"],
      ["/apple-icon.png", "image/png"],
    ] as const) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"]).toContain(type);
    }
    await page.goto("/cs");
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  });
});
