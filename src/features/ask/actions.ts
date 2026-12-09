"use server";

import { getTranslations } from "next-intl/server";
import { requireMember } from "@/server/auth/guards";
import { createRequestFromQuestion } from "@/server/dal/requests";
import { asLocale, guarded } from "@/features/shared/action";
import { AskBoardInput } from "./schemas";

export type AskBoardOutcome = { ok: true; message: string } | { ok: false; message: string };

/**
 * "Zeptat se výboru" from an answer (C§22.8, M3.10): one tap sends the
 * question to the board as a request. Authorised here like every action:
 * the live membership, then RLS on the question and the request.
 */
export async function askBoard(rawLocale: unknown, raw: unknown): Promise<AskBoardOutcome> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Ask" });
  const parsed = AskBoardInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: t("board.failed") };
  const input = parsed.data;
  const result = await guarded(locale, async () => {
    const member = await requireMember(input.buildingId);
    return createRequestFromQuestion(member, {
      questionId: input.questionId,
      idempotencyKey: input.idempotencyKey,
      note: t("board.note"),
    });
  });
  if ("status" in result) return { ok: false, message: result.message };
  if (!result.ok) return { ok: false, message: t("board.failed") };
  return { ok: true, message: t("board.sent") };
}
