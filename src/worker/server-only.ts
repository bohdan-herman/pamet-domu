// Wrangler bundles worker.ts with esbuild, which resolves the "server-only"
// package to its throwing client entry. Everything in that bundle runs on the
// server, so wrangler.jsonc aliases "server-only" to this empty module. Next.js
// still enforces the real guard for every module it bundles.
export {};
