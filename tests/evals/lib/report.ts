// Eval output: one JSON file per run in tests/evals/results/ (git-ignored;
// numbers worth keeping go to docs/evals.md by hand) and a short summary on
// the console. Reports carry ids, keys, scores and costs — answers only for
// the synthetic seed corpus, never real documents.
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const RESULTS = resolve(import.meta.dirname, "../results");

export async function writeReport(suite: string, report: Record<string, unknown>): Promise<string> {
  await mkdir(RESULTS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = resolve(RESULTS, `${suite}-${stamp}.json`);
  await writeFile(
    file,
    `${JSON.stringify({ suite, at: new Date().toISOString(), ...report }, null, 2)}\n`,
  );
  return file;
}

export const pct = (value: number): string => `${(value * 100).toFixed(1)} %`;

/** A Markdown table for the console (and for pasting into docs/evals.md). */
export function table(header: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}
