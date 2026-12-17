"use server";

import { getTranslations } from "next-intl/server";
import { requireMember } from "@/server/auth/guards";
import { revalidatePath } from "next/cache";
import { listConversationsPage } from "@/server/dal/conversations";
import { createRequest } from "@/server/dal/requests";
import { getEnv } from "@/server/platform/env";
import { withinLimit } from "@/server/platform/ratelimit";
import { asLocale, guarded } from "@/features/shared/action";
import { AskBoardInput, OlderConversationsInput } from "./schemas";

export type AskBoardOutcome =
  { ok: true; message: string; requestId: string; sentAt: string } | { ok: false; message: string };

/**
 * "Odeslat výboru" from the escalation sheet (04-screens § 13, M5.3): the
 * owner's edited subject and message go to the board as a request. The
 * request keeps the original question (read under RLS, never taken from
 * the client) and, only if she ticked it, a link to her answer that opens
 * only for her. Authorised here like every action: the live membership,
 * then RLS on the question and the request. The same key ⇒ one request.
 */
export async function askBoard(rawLocale: unknown, raw: unknown): Promise<AskBoardOutcome> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Ask" });
  const parsed = AskBoardInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: t("board.failed") };
  const input = parsed.data;
  const result = await guarded(locale, async () => {
    const member = await requireMember(input.buildingId);
    if (!(await withinLimit(getEnv().RL_CHAT, `request:${member.userId}`))) {
      return { ok: false as const, code: "rate_limited" as const };
    }
    const created = await createRequest(member, {
      subject: input.subject,
      category: "question",
      body: input.body,
      idempotencyKey: input.idempotencyKey,
      fromQuestion: { questionId: input.questionId, answerLink: input.answerLink },
    });
    if (created.ok) revalidatePath(`/${locale}/b/${member.buildingId}`, "layout");
    return created;
  });
  if ("status" in result) return { ok: false, message: result.message };
  if (!result.ok) {
    const errors = await getTranslations({ locale, namespace: "Errors" });
    return {
      ok: false,
      message: result.code === "rate_limited" ? errors("rateLimited") : t("board.failed"),
    };
  }
  return {
    ok: true,
    message: t("board.sent"),
    requestId: result.requestId,
    sentAt: new Date().toISOString(),
  };
}

export type OlderConversations =
  | { ok: true; items: { id: string; title: string }[]; nextCursor: string | null }
  | { ok: false; message: string };

/** The next page of the asker's own conversations (QA GAP-3); RLS keeps them hers. */
export async function loadOlderConversationsAction(
  raw: unknown,
  rawLocale: unknown,
): Promise<OlderConversations> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Ask" });
  const input = OlderConversationsInput.safeParse(raw);
  if (!input.success) return { ok: false, message: t("ui.header.olderFailed") };
  const result = await guarded(locale, async () => {
    const member = await requireMember(input.data.buildingId);
    const page = await listConversationsPage(member, input.data.cursor);
    return {
      ok: true as const,
      items: page.items.map((c) => ({ id: c.id, title: c.title })),
      nextCursor: page.nextCursor,
    };
  });
  return "status" in result ? { ok: false, message: t("ui.header.olderFailed") } : result;
}
