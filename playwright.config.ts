import { defineConfig, devices } from "@playwright/test";

// E2E runs against the real Worker build (`pnpm build:worker`, served by wrangler
// dev), where worker.ts adds the CSP and security headers. Set E2E_BASE_URL to
// test a deployed preview instead.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:8792";

export default defineConfig({
  testDir: "tests/e2e",
  // Local runs expire the demo copies of earlier runs (see the file).
  globalSetup: "./tests/e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // One local Worker (wrangler dev) is one workerd process: it serves every
  // page and also runs ingestion (pdf.js) from the local queue, so parallel
  // journeys starve each other of CPU in a way deployed Workers never do,
  // and timings stop meaning anything. A deployed preview takes the default.
  workers: process.env.E2E_BASE_URL ? undefined : 1,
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
