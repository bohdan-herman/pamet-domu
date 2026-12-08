import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

// Initial JavaScript per route, gzip (architecture § 12). Next.js 16.5 +
// React 19.3 alone measure ≈ 139 KB gzip, see docs/perf.md.
const BUDGETS_KB: Record<string, number> = { "/cs": 145 };

for (const [path, budget] of Object.entries(BUDGETS_KB)) {
  test(`${path} loads at most ${budget} KB of JavaScript (gzip)`, async ({ page }) => {
    const sizes: Promise<number>[] = [];
    page.on("response", (response) => {
      if (response.request().resourceType() === "script") {
        sizes.push(response.body().then((body) => gzipSync(body).length));
      }
    });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const total = (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0);
    expect(total / 1024).toBeLessThanOrEqual(budget);
  });
}
