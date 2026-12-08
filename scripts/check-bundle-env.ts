// Runs after `opennextjs-cloudflare build`. OpenNext copies the values of the
// `.env*` files Next.js loads into the Worker bundle. The app takes no
// configuration from those files (wrangler vars and secrets only), so any
// embedded value is a leak waiting to be deployed, e.g. an owner database URL.
import { pathToFileURL } from "node:url";

const file = pathToFileURL(".open-next/cloudflare/next-env.mjs").href;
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
