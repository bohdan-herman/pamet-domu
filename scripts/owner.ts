// pnpm db:owner <preview|production> <command…>
// Runs a command as the Neon owner of one branch: DATABASE_URL_OWNER is taken
// from DATABASE_URL_OWNER_<TARGET> in .env.owner (git-ignored, never loaded by
// Next.js or OpenNext). Production additionally needs OWNER_PRODUCTION_APPROVED=yes,
// set only after the author's explicit approval.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const [target, ...command] = process.argv.slice(2);
if ((target !== "preview" && target !== "production") || command.length === 0) {
  console.error("Usage: pnpm db:owner <preview|production> <command…>");
  process.exit(2);
}
if (target === "production" && process.env.OWNER_PRODUCTION_APPROVED !== "yes") {
  console.error("Production needs the author's approval: set OWNER_PRODUCTION_APPROVED=yes.");
  process.exit(2);
}
if (existsSync(".env.owner")) process.loadEnvFile(".env.owner");

const url = process.env[`DATABASE_URL_OWNER_${target.toUpperCase()}`];
if (!url) {
  console.error(`DATABASE_URL_OWNER_${target.toUpperCase()} is not set (.env.owner).`);
  process.exit(2);
}

const [program = "", ...args] = command;
const result = spawnSync(program, args, {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL_OWNER: url },
});
process.exit(result.status ?? 1);
