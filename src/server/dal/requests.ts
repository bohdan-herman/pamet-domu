import "server-only";
import type { BuildingMember } from "@/server/auth/guards";
import { dbErrorInfo, SQLSTATE } from "@/server/db/errors";
import { withUser } from "@/server/db/rls";
import { conversationTitle } from "@/lib/ask";

export type AskBoardResult = { ok: true; requestId: string } | { ok: false; code: "not_found" };

/**
 * "Ask the board" (M3.10, C§22.8): a request whose subject and first
 * message are the asker's own question, nothing else from the
 * conversation (the board sees only this question). The question must be
 * one of the asker's messages in this building (RLS). The same key gives
 * the same request: a double tap or a retry creates one.
 */
export async function createRequestFromQuestion(
  viewer: BuildingMember,
  input: { questionId: string; idempotencyKey: string; note: string },
): Promise<AskBoardResult> {
  const existing = () =>
    withUser(viewer, (tx) =>
      tx.request.findFirst({
        where: { buildingId: viewer.buildingId, idempotencyKey: input.idempotencyKey },
        select: { id: true },
      }),
    );
  const found = await existing();
  if (found) return { ok: true, requestId: found.id };

  try {
    return await withUser(viewer, async (tx) => {
      const question = await tx.message.findFirst({
        where: { id: input.questionId, buildingId: viewer.buildingId, role: "user" },
        select: { content: true },
      });
      if (!question) return { ok: false as const, code: "not_found" as const };
      const requestId = crypto.randomUUID();
      await tx.request.create({
        data: {
          id: requestId,
          buildingId: viewer.buildingId,
          authorId: viewer.userId,
          subject: conversationTitle(question.content),
          category: "question",
          fromMessageId: input.questionId,
          idempotencyKey: input.idempotencyKey,
        },
        select: { id: true },
      });
      await tx.requestMessage.create({
        data: {
          requestId,
          buildingId: viewer.buildingId,
          authorId: viewer.userId,
          body: `${question.content}\n\n${input.note}`,
          isBoardReply: viewer.role === "board",
        },
        select: { id: true },
      });
      return { ok: true as const, requestId };
    });
  } catch (error) {
    if (dbErrorInfo(error).sqlState !== SQLSTATE.uniqueViolation) throw error;
    const winner = await existing();
    if (!winner) throw error;
    return { ok: true, requestId: winner.id };
  }
}
