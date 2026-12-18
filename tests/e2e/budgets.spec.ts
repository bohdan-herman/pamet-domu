import { gzipSync } from "node:zlib";
import { expect, test, type Page, type Response } from "@playwright/test";
import { person, signUp } from "./support";

// Initial JavaScript per route, gzip (architecture § 12, as amended in M1):
// budget = the framework floor + the route's feature JS. Only our own origin
// counts; Cloudflare's Turnstile script is third-party and loads only on the
// auth forms. Numbers: docs/perf.md.
const FRAMEWORK_FLOOR_KB = 140; // Next.js 16.5 + React 19.3 on a page without client components
const FEATURE_BUDGET_KB: Record<string, number> = {
  // M7: the "Vyzkoušet demo" island (Turnstile flow, slow/offline/error
  // states) ≈ 4 KB, plus ≈ 3 KB of header links Turbopack repeats in the
  // page chunk (they are in the error boundary's chunk too). Was 5.
  landing: 8,
  "sign-in": 20,
  "sign-up": 20,
  invite: 15,
  // Building pages: the app frame (navigation, account) ≈ 5 KB, then the
  // page's own JS. Base UI's menus and dialogs load on first use
  // (src/components/ui/on-demand.tsx), so no page carries them up front.
  home: 10, // the ask box, the deadline list
  units: 15,
  members: 10, // was 60 with Base UI Menu + AlertDialog up front
  invites: 10, // was 65 with Base UI Dialog + Menu + AlertDialog
  // Roadmap M2: /documents ≤ 170 KB gzip in all; the empty drive is measured.
  // pdf.js on a document page is a static asset fetched after the viewer
  // mounts (docs/perf.md).
  documents: 12, // was 30 with the upload Dialog up front
  // Roadmap M3 asks /ask ≤ 130 KB, below the framework floor; floor + 25 KB
  // (the streaming view, its source panel and the restricted Markdown
  // renderer; the Anthropic SDK never ships to the client). Was 40.
  ask: 25,
  inbox: 18, // the list, the thread, the reply composer with its stream
  announcements: 10,
  deadlines: 12,
  review: 8,
  registers: 8,
  connections: 10,
};

async function firstPartyScriptKb(page: Page, path: string): Promise<number> {
  const sizes: Promise<number>[] = [];
  const origin = new URL(page.url() === "about:blank" ? "http://x" : page.url()).origin;
  const listener = (response: Response) => {
    const url = new URL(response.url());
    if (response.request().resourceType() === "script" && response.status() === 200) {
      if (
        url.hostname === "challenges.cloudflare.com" ||
        (origin !== "http://x" && url.origin !== origin)
      )
        return;
      sizes.push(response.body().then((body) => gzipSync(body).length));
    }
  };
  page.on("response", listener);
  await page.goto(path, { waitUntil: "load" });
  await page.waitForTimeout(1_500); // late chunks; Turnstile keeps the network busy, so no "networkidle"
  page.off("response", listener);
  return (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0) / 1024;
}

const check = async (page: Page, name: string, path: string) => {
  const kb = await firstPartyScriptKb(page, path);
  test.info().annotations.push({ type: "js-kb", description: `${name} ${kb.toFixed(1)}` });
  expect(kb, `${name}: ${kb.toFixed(1)} KB`).toBeLessThanOrEqual(
    FRAMEWORK_FLOOR_KB + (FEATURE_BUDGET_KB[name] ?? 0),
  );
};

test("public routes stay within floor + feature budget", async ({ browser }) => {
  for (const [name, path] of [
    ["landing", "/cs"],
    ["sign-in", "/cs/sign-in"],
    ["sign-up", "/cs/sign-up"],
    ["invite", "/cs/invite"],
  ] as const) {
    const context = await browser.newContext(); // empty cache per route
    await check(await context.newPage(), name, path);
    await context.close();
  }
});

test("building routes stay within floor + feature budget", async ({ browser }) => {
  test.slow();
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(page, person("Budget"));
  await page.getByRole("link", { name: "Založit dům" }).click();
  await page.getByLabel("Název domu").fill("Rozpočet");
  await page.getByRole("button", { name: "Založit dům" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rozpočet" })).toBeVisible();
  const base = new URL(page.url()).pathname;
  // fresh page per route: a client-side navigation would load only the difference
  const cookies = await context.cookies();
  await context.close();
  for (const [name, path] of [
    ["home", base],
    ["units", `${base}/settings/units`],
    ["members", `${base}/settings/members`],
    ["invites", `${base}/settings/invites`],
    ["documents", `${base}/documents`],
    ["ask", `${base}/ask`],
    ["inbox", `${base}/inbox`],
    ["announcements", `${base}/inbox/announcements`],
    ["deadlines", `${base}/deadlines`],
    ["review", `${base}/review`],
    ["registers", `${base}/registers/resolutions`],
    ["connections", `${base}/settings/connections`],
  ] as const) {
    const fresh = await browser.newContext(); // empty cache, same session
    await fresh.addCookies(cookies);
    await check(await fresh.newPage(), name, path);
    await fresh.close();
  }
});
