// pnpm size — after `next build` (or `pnpm build:worker`). Two guards over
// the client chunks; what one route downloads is budgeted per route in
// tests/e2e/budgets.spec.ts. Numbers and reasons: docs/perf.md § M8.
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(".next/build-manifest.json", "utf8"));
const chunks = (files) => files.map((file) => `.next/${file}`);

const guards = [
  {
    name: "Framework floor: the root chunks every page loads (React, Next.js runtime)",
    path: chunks(manifest.rootMainFiles),
    gzip: true,
    limit: "137 kB",
  },
  {
    name: "All client chunks except the nomodule polyfills (regression guard)",
    path: [".next/static/chunks/**/*.js", ...chunks(manifest.polyfillFiles).map((f) => `!${f}`)],
    gzip: true,
    limit: "430 kB",
  },
];

export default guards;
