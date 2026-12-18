// node scripts/seed-render.ts
// M2.9: render the synthetic seed documents (seed-corpus/source/*.html) to
// A4 PDFs with a real text layer, at the paths listed in seed-corpus/manifest.json.
// Every page carries the "synthetic document" watermark in its header and
// footer; the HTML sources deliberately do not contain it.
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { readSeedManifest, SEED_ROOT as root } from "./lib/seed-manifest.ts";

const { documents } = await readSeedManifest();

const WATERMARK = "SYNTETICKÝ DOKUMENT – vytvořeno pro demo";
const style = "width:100%;font-family:sans-serif;font-size:7.5px;color:#888;text-align:center;";
const headerTemplate = `<div style="${style}">${WATERMARK}</div>`;
const footerTemplate =
  `<div style="${style}">${WATERMARK} · ` +
  `<span class="pageNumber"></span> / <span class="totalPages"></span></div>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const doc of documents.filter((d) => d.provenance === "synthetic")) {
    const output = resolve(root, doc.file);
    await mkdir(dirname(output), { recursive: true });
    await page.goto(pathToFileURL(resolve(root, doc.source)).href, { waitUntil: "load" });
    await page.pdf({
      path: output,
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      margin: { top: "20mm", bottom: "20mm", left: "20mm", right: "20mm" },
    });
    console.log(`${doc.key} -> ${doc.file}`);
  }
} finally {
  await browser.close();
}
