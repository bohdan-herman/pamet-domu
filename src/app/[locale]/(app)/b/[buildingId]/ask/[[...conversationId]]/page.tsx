import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Toaster } from "@/components/ui/toaster";
import { buildingPageTitle } from "@/features/buildings/page-title";
import { AskView } from "@/features/ask/components/ask-view";
import type { AskLabels } from "@/features/ask/labels";
import type { ClientTurn } from "@/features/ask/types";
import { documentLabels } from "@/features/documents/labels";
import { pageLocale } from "@/i18n/locale";
import { questionsLeft } from "@/lib/ask";
import { CHAT_SETTINGS } from "@/server/ai/models";
import { memberOnPage } from "@/server/auth/pages";
import {
  askerUnitLabels,
  getConversation,
  listConversationsPage,
  type ConversationView,
} from "@/server/dal/conversations";
import { requestsFromQuestions } from "@/server/dal/requests";
import { getAllowance } from "@/server/dal/usage";
import { chatLimits, getEnv } from "@/server/platform/env";

type Props = PageProps<"/[locale]/b/[buildingId]/ask/[[...conversationId]]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const t = await getTranslations({ locale, namespace: "Ask" });
  return { title: await buildingPageTitle(locale, (await params).buildingId, t("title")) };
}

const sentOf = (request: { requestId: string; createdAt: Date } | undefined) =>
  request ? { requestId: request.requestId, at: request.createdAt.toISOString() } : null;

const toTurns = (
  conversation: ConversationView | null,
  sent: Map<string, { requestId: string; createdAt: Date }>,
): ClientTurn[] =>
  (conversation?.turns ?? []).map((turn) => ({
    key: turn.question.id,
    questionId: turn.question.id,
    question: turn.question.content,
    askedAt: turn.question.createdAt.toISOString(),
    answer: turn.answer
      ? {
          id: turn.answer.id,
          status: turn.answer.status,
          content: turn.answer.content,
          citations: turn.answer.citations,
          sources: turn.answer.sources,
          revoked: turn.answer.revoked,
          searchedDocuments: null,
          requestId: null,
        }
      : null,
    sentToBoard: sentOf(sent.get(turn.question.id)),
  }));

/**
 * Ask (04-screens § 4, US-10–12): a new question at /ask, an earlier
 * conversation at /ask/:id. Someone else's conversation, or one in another
 * building, is the not-found page (RLS returns nothing).
 */
export default async function AskPage({ params }: Props) {
  const locale = await pageLocale(params);
  const { buildingId, conversationId: segments = [] } = await params;
  const base = `/${locale}/b/${buildingId}/ask`;
  const viewer = await memberOnPage(locale, buildingId, base);
  const [id, ...rest] = segments;
  if (rest.length > 0 || (id !== undefined && !z.uuid().safeParse(id).success)) notFound();

  const env = getEnv();
  const limits = chatLimits(env, viewer.role);
  const [conversation, history, allowance, unitLabels, t, documents] = await Promise.all([
    id ? getConversation(viewer, id) : Promise.resolve(null),
    listConversationsPage(viewer, null),
    getAllowance(viewer, limits.userDayMicroUsd),
    askerUnitLabels(viewer),
    getTranslations({ locale, namespace: "Ask" }),
    documentLabels(locale),
  ]);
  if (id && !conversation) notFound();
  // "Odesláno výboru 20:42" under the questions she already sent (owners only).
  const sent =
    conversation && viewer.role === "owner"
      ? await requestsFromQuestions(
          viewer,
          conversation.turns.map((turn) => turn.question.id),
        )
      : new Map<string, { requestId: string; createdAt: Date }>();

  return (
    <>
      <AskView
        locale={locale}
        buildingId={buildingId}
        scope={{ role: viewer.role, unitLabels }}
        conversation={
          conversation
            ? { id: conversation.id, title: conversation.title, turnCount: conversation.turnCount }
            : null
        }
        initialTurns={toTurns(conversation, sent)}
        history={history.items.map((h) => ({ id: h.id, title: h.title }))}
        historyCursor={history.nextCursor}
        allowance={questionsLeft(
          allowance.limitMicroUsd,
          allowance.usedMicroUsd,
          CHAT_SETTINGS.estimateMicroUsd,
        )}
        labels={t.raw("ui") as AskLabels}
        viewerLabels={documents.viewer("")}
      />
      <Toaster />
    </>
  );
}
