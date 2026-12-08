import { defineConfig, devices } from "@playwright/test";

// E2E runs against the real Worker build (`pnpm build:worker`, served by wrangler
// dev), where worker.ts adds the CSP and security headers. Set E2E_BASE_URL to
// test a deployed preview instead.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:8792";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm preview:serve",
        url: `${baseURL}/api/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 300_000,
      },
});
