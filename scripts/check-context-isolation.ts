// pnpm check:context-isolation [requests=200]
// M0.5 spike / ADR 0004 T4 + T12 against a deployed Worker: parallel requests
// for two users through the real pool (Neon pooler or Hyperdrive). Every
// response must show the caller's own id, both after HMAC verification and in
// the raw setting read with a cacheable query text.
import { randomUUID } from "node:crypto";
import { postAdmin } from "./lib/admin-client.ts";

const total = Number(process.argv[2] ?? 200);
const users = [randomUUID(), randomUUID()];

type Seen = { verifiedUserId: string | null; settingUserId: string | null; via: string };
type Result = { userId: string; ms: number } & (
  { ok: true; seen: Seen } | { ok: false; status: number }
);

const started = performance.now();
const results = await Promise.all(
  Array.from({ length: total }, async (_, index): Promise<Result> => {
    const userId = users[index % 2] ?? "";
    const t0 = performance.now();
    const response = await postAdmin("/api/admin/diagnostics/context", { userId });
    const ms = performance.now() - t0;
    if (!response.ok) return { userId, ms, ok: false, status: response.status };
    return { userId, ms, ok: true, seen: (await response.json()) as Seen };
  }),
);

const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p: number) =>
  Math.round(latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))] ?? 0);
const errors = results.flatMap((r) => (r.ok ? [] : [r.status]));
const mismatches = results.filter(
  (r) => r.ok && (r.seen.verifiedUserId !== r.userId || r.seen.settingUserId !== r.userId),
);
const via: Record<string, number> = {};
for (const r of results) if (r.ok) via[r.seen.via] = (via[r.seen.via] ?? 0) + 1;

console.log(
  JSON.stringify(
    {
      requests: total,
      users: users.length,
      via,
      errors: errors.length,
      errorStatuses: [...new Set(errors)],
      mismatches: mismatches.length,
      latencyMs: { p50: pct(0.5), p95: pct(0.95), max: pct(1) },
      wallMs: Math.round(performance.now() - started),
    },
    null,
    2,
  ),
);
process.exit(errors.length === 0 && mismatches.length === 0 ? 0 : 1);
