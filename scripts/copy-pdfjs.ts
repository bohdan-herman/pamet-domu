// Copies the pdf.js browser build to public/pdfjs (git-ignored), from where
// the document viewer imports it at runtime (M2.8). Keeping pdf.js out of
// the bundles keeps /documents within its JS budget and out of the Worker.
// Runs on postinstall; the version is the pinned pdfjs-dist.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const build = join(dirname(require.resolve("pdfjs-dist/package.json")), "build");
const target = join(import.meta.dirname, "..", "public", "pdfjs");

mkdirSync(target, { recursive: true });
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  copyFileSync(join(build, file), join(target, file));
}
console.log(`pdf.js copied to ${target}`);
