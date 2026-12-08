// pnpm check:hyperdrive [config-id …]
// ADR 0004 T12: every Hyperdrive config the Worker binds must have query
// caching disabled. Hyperdrive's cache key is the query text, not app.ctx, so a
// cached result could cross users. Checks the ids bound in wrangler.jsonc (all
// environments) plus any ids passed as arguments. Needs wrangler credentials.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";

type Binding = { binding: string; id: string };
type WorkerConfig = { hyperdrive?: Binding[]; env?: Record<string, { hyperdrive?: Binding[] }> };

const { config } = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync("wrangler.jsonc", "utf8"),
);
const wrangler = config as WorkerConfig;
const bound = [wrangler, ...Object.values(wrangler.env ?? {})].flatMap(
  (env) => env.hyperdrive ?? [],
);
const ids = [...new Set([...bound.map((b) => b.id), ...process.argv.slice(2)])];

if (ids.length === 0) {
  console.log("No Hyperdrive configs are bound; nothing to check.");
  process.exit(0);
}

let failed = false;
for (const id of ids) {
  const output = execFileSync("node_modules/.bin/wrangler", ["hyperdrive", "get", id], {
    encoding: "utf8",
  });
  const details = JSON.parse(output.slice(output.indexOf("{"))) as {
    name: string;
    caching?: { disabled?: boolean };
  };
  const disabled = details.caching?.disabled === true;
  console.log(`${details.name} (${id}): caching ${disabled ? "disabled" : "ENABLED"}`);
  failed ||= !disabled;
}
process.exit(failed ? 1 : 0);
