// Runs after `opennextjs-cloudflare build`. OpenNext copies the values of the
// `.env*` files Next.js loads into the Worker bundle. The app takes no
// configuration from those files (wrangler vars and secrets only), so any
// embedded value is a leak waiting to be deployed, e.g. an owner database URL.
//
// It also refuses Cloudflare's Turnstile test keys anywhere in the build
// output (M7): the site key reaches the page at runtime from the Worker's
// env, so a key in the bundle can only be a hard-coded one, and a test key
// in a deployed build would wave every bot through.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const OUTPUT = ".open-next";
const TURNSTILE_TEST_KEY = /\b[123]x0{20,}[A-F]{2}\b/;
const SCANNED = /\.(m?js|json|html|rsc|txt)$/;

const file = pathToFileURL(join(OUTPUT, "cloudflare/next-env.mjs")).href;
const modes = (await import(file)) as Record<string, Record<string, string>>;
const embedded = Object.entries(modes).flatMap(([mode, vars]) =>
  Object.keys(vars).map((key) => `${mode}:${key}`),
);

if (embedded.length > 0) {
  console.error(`Environment values embedded in the Worker bundle: ${embedded.join(", ")}`);
  console.error("Move them out of .env* files (owner URLs belong in .env.owner).");
  process.exit(1);
}
console.log("No .env values embedded in the Worker bundle.");

const withTestKey = readdirSync(OUTPUT, { recursive: true, encoding: "utf8" })
  .filter((path) => SCANNED.test(path))
  .filter((path) => {
    const full = join(OUTPUT, path);
    try {
      return TURNSTILE_TEST_KEY.test(readFileSync(full, "utf8"));
    } catch {
      return false; // a directory named like a file
    }
  });

if (withTestKey.length > 0) {
  console.error(`Turnstile test keys in the build output: ${withTestKey.join(", ")}`);
  console.error("Site keys come from the Worker's env (wrangler vars / secrets), never from code.");
  process.exit(1);
}
console.log("No Turnstile test keys in the build output.");
