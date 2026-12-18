// pnpm check:queue <echo|fail>
// M0.6: enqueue a diagnostic probe; the Worker's queue() handler logs the
// result (read it with `wrangler tail`). `fail` exercises retries + DLQ.
// (The M0.9 `pdf_text` CPU probe was retired in M2: real ingestion of a
// seed PDF measures the parse now.)
import { postAdmin } from "./lib/admin-client.ts";

const name = process.argv[2] ?? "echo";
if (name !== "echo" && name !== "fail") throw new Error("Probe must be echo or fail");

const response = await postAdmin("/api/admin/diagnostics/queue", { name });
console.log(response.status, JSON.stringify(await response.json()));
process.exit(response.ok ? 0 : 1);
