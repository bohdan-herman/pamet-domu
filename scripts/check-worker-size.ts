// pnpm check:worker-size — after `pnpm build:worker`.
// Keeps the server bundle lean (Workers startup time and size limits): a
// wrangler dry run reports the compressed upload, which must stay under budget.
// 7 MiB of the 10 MiB Workers Paid limit (user decision 2026-12-15, ADR 0001
// and docs/perf.md): server-side pdf.js and the Prisma query compiler weigh.
import { execFileSync } from "node:child_process";

const BUDGET_KIB = 7 * 1024;

const output = execFileSync(
  "node_modules/.bin/wrangler",
  ["deploy", "--dry-run", "--env", "preview", "--outdir", ".wrangler/dry-run"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const match = /Total Upload: ([\d.]+) KiB \/ gzip: ([\d.]+) KiB/.exec(output);
if (!match) {
  console.error("Could not read the upload size from wrangler's dry run.");
  process.exit(1);
}
const gzipKiB = Number(match[2]);
console.log(`Worker upload: ${match[1]} KiB, gzip ${gzipKiB} KiB (budget ${BUDGET_KIB} KiB gzip)`);
process.exit(gzipKiB <= BUDGET_KIB ? 0 : 1);
