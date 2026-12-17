import "server-only";
import type { BoardViewer } from "@/server/auth/guards";
import { loadDemoTemplate, pendingTemplateSteps } from "@/server/dal/demo";
import { findMemberContext } from "@/server/dal/memberships";
import { confirmVerified, listReviewQueue, markReviewed } from "@/server/dal/review";
import type { IngestMessage } from "@/server/queue/messages";

/**
 * The operator steps of `pnpm seed:demo` that need the app's own code
 * (M7.1): queueing the template's ingestion on a deployed Worker, and the
 * board's review of the extracted fields, so the copies start with
 * confirmed registers and deadlines. Both act on the template only: its
 * board member is found by the template function, never named by the
 * caller.
 */

async function templateBoard(): Promise<BoardViewer | null> {
  const template = await loadDemoTemplate();
  const member = template?.members.find((m) => m.role === "board");
  if (!template || !member) return null;
  const context = await findMemberContext({ userId: member.userId }, template.templateId);
  if (!context || context.role !== "board") return null;
  return {
    ...context,
    role: "board",
    userId: member.userId,
    buildingId: template.templateId,
    email: "",
    name: "",
  };
}

/** Queues the template's pending steps (the queue consumer runs them). */
export async function queueTemplateIngestion(
  enqueue: (message: IngestMessage) => Promise<void>,
): Promise<number | null> {
  const template = await loadDemoTemplate();
  if (!template) return null;
  const steps = await pendingTemplateSteps(template.templateId);
  for (const step of steps) {
    await enqueue({
      v: 1,
      kind: "ingest",
      requestId: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      ...step,
    });
  }
  return steps.length;
}

/**
 * "Potvrdit ověřené" on every processed template document, and "reviewed"
 * where nothing is left pending. Fields the verifier could not confirm
 * stay pending: the copies' review queue then has real work to show.
 * Documents in `keepInReview` are left untouched, so every copy's board
 * opens on one document waiting in "Ke kontrole" (design review M-11).
 */
export async function finalizeTemplate(keepInReview: readonly string[] = []): Promise<{
  documents: number;
  confirmed: number;
  deadlines: number;
} | null> {
  const board = await templateBoard();
  if (!board) return null;
  const queue = await listReviewQueue(board);
  let confirmed = 0;
  let deadlines = 0;
  for (const item of queue) {
    if (keepInReview.includes(item.documentId)) continue;
    const result = await confirmVerified(board, item.documentId);
    if (!result.ok) continue;
    confirmed += result.fieldIds.length;
    deadlines += result.newDeadlines.length;
    await markReviewed(board, item.documentId);
  }
  return { documents: queue.length, confirmed, deadlines };
}
