// pnpm measure:with-user [n] — what withUser() costs per request (M1 performance check).
// Compares a bare query with the same query inside the signed-context
// transaction withUser() runs (BEGIN; set_config('app.ctx'); query; COMMIT),
// on one warm connection as app_user. Env: DATABASE_URL_APP and
// DB_CONTEXT_HMAC_KEY (e.g. node --env-file=.dev.vars.preview …). Read-only.
import { createHmac } from "node:crypto";
import pg from "pg";

const url = process.env.DATABASE_URL_APP;
const key = process.env.DB_CONTEXT_HMAC_KEY;
const n = Number(process.argv[2] ?? 50);
if (!url || !key) {
  console.error("Set DATABASE_URL_APP and DB_CONTEXT_HMAC_KEY.");
  process.exit(2);
}

const signed = () => {
  const payload = Buffer.from(
    JSON.stringify({
      k: "job",
      job: "measure",
      exp: Math.floor(Date.now() / 1000) + 60,
      rid: "measure",
    }),
  ).toString("base64url");
  return `${payload}.${createHmac("sha256", key).update(payload).digest("hex")}`;
};

const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[
    Math.min(values.length - 1, Math.floor((p / 100) * values.length))
  ] ?? 0;

const client = new pg.Client({ connectionString: url });
await client.connect();
const bare: number[] = [];
const inContext: number[] = [];
try {
  for (let i = 0; i < n + 5; i++) {
    let start = performance.now();
    await client.query("select app.current_actor_kind()");
    const a = performance.now() - start;

    start = performance.now();
    await client.query("begin");
    await client.query("select set_config('app.ctx', $1, true)", [signed()]);
    await client.query("select app.current_actor_kind()");
    await client.query("commit");
    const b = performance.now() - start;
    if (i >= 5) {
      bare.push(a);
      inContext.push(b);
    }
  }
} finally {
  await client.end();
}
const row = (label: string, v: number[]) =>
  `${label.padEnd(22)} p50 ${percentile(v, 50).toFixed(2)} ms  p95 ${percentile(v, 95).toFixed(2)} ms`;
console.log(`n = ${n}, one warm connection`);
console.log(row("bare query", bare));
console.log(row("withUser() transaction", inContext));
console.log(
  `overhead p50 ${(percentile(inContext, 50) - percentile(bare, 50)).toFixed(2)} ms (3 extra statements)`,
);
