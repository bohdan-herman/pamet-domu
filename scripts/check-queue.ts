// pnpm check:queue <echo|fail|pdf_text> [pages=20]
// M0.6 / M0.9: enqueue a diagnostic probe; the Worker's queue() handler logs
// the result (read it with `wrangler tail`). `fail` exercises retries + DLQ.
import { postAdmin } from "./lib/admin-client.ts";
import { fillerPages, textPdf } from "./lib/text-pdf.ts";

const name = process.argv[2] ?? "echo";
const pages = Number(process.argv[3] ?? 20);

const probe =
  name === "pdf_text"
    ? { name, pdfBase64: Buffer.from(textPdf(fillerPages(pages))).toString("base64") }
    : { name };

const response = await postAdmin("/api/admin/diagnostics/queue", probe);
console.log(response.status, JSON.stringify(await response.json()));
process.exit(response.ok ? 0 : 1);
