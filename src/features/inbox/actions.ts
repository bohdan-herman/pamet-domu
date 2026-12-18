"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { requireBoard, requireMember, type BuildingMember } from "@/server/auth/guards";
import { discardAnnouncementDraft, publishAnnouncement } from "@/server/dal/announcements";
import { decodeCursor } from "@/server/dal/documents";
import {
  createRequest,
  listRequests,
  markRequestRead,
  nextUnreadRequestId,
  replyToRequest,
  updateRequest,
} from "@/server/dal/requests";
import { getEnv } from "@/server/platform/env";
import { withinLimit } from "@/server/platform/ratelimit";
import { asLocale, typedFailure, typedGuarded, type ActionFailure } from "@/features/shared/action";
import { filtersOf } from "./filters";
import { toClientRow } from "./rows";
import {
  CreateRequestInput,
  DiscardDraftInput,
  LoadMoreRequestsInput,
  MarkReadInput,
  PublishAnnouncementInput,
  ReplyInput,
  UpdateRequestInput,
} from "./schemas";
import type { ClientRequestRow } from "./types";

/** A typed failure with the fields to mark (C§3 inline errors). */
export type InboxFailure = ActionFailure & { fields?: Record<string, string> };

const refresh = (locale: Locale, buildingId: string) =>
  revalidatePath(`/${locale}/b/${buildingId}`, "layout");

/** Requests and replies count against the member's chat limiter (10/min): cheap spam guard. */
const withinRequestLimit = (member: BuildingMember) =>
  withinLimit(getEnv().RL_CHAT, `request:${member.userId}`);

function issuesOf(error: { issues: { path: PropertyKey[] }[] }, messages: Record<string, string>) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    const message = messages[field];
    if (message) fields[field] ??= message;
  }
  return fields;
}

/** [Nový požadavek] (04-screens § 11): an owner (or a board member) writes to the board. */
export async function createRequestAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; requestId: string; message: string } | InboxFailure> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Inbox" });
  const input = CreateRequestInput.safeParse(raw);
  if (!input.success) {
    return {
      ...(await typedFailure(locale, "invalid")),
      fields: issuesOf(input.error, {
        subject: t("new.subjectError"),
        body: t("new.bodyError"),
        category: t("new.categoryError"),
      }),
    };
  }
  return typedGuarded(locale, async () => {
    const member = await requireMember(input.data.buildingId);
    if (!(await withinRequestLimit(member))) return typedFailure(locale, "rate_limited");
    const result = await createRequest(member, {
      subject: input.data.subject,
      category: input.data.category,
      body: input.data.body,
      idempotencyKey: input.data.idempotencyKey,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, member.buildingId);
    return { ok: true as const, requestId: result.requestId, message: t("new.sent") };
  });
}

/**
 * A message in a thread: the board's reply (with a draft's verified
 * sources and the status after sending) or the owner's follow-up. An
 * unedited AI draft needs the board member's confirmation (C§24).
 */
export async function replyAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; message: string; nextId: string | null } | InboxFailure> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Inbox" });
  const input = ReplyInput.safeParse(raw);
  if (!input.success) {
    return {
      ...(await typedFailure(locale, "invalid", t("reply.invalid"))),
      fields: issuesOf(input.error, { text: t("reply.textError") }),
    };
  }
  return typedGuarded(locale, async () => {
    const member = await requireMember(input.data.buildingId);
    if (!(await withinRequestLimit(member))) return typedFailure(locale, "rate_limited");
    const result = await replyToRequest(member, {
      requestId: input.data.requestId,
      text: input.data.text,
      citations: input.data.citations,
      aiDrafted: input.data.aiDrafted,
      aiEdited: input.data.aiEdited,
      statusAfter: input.data.statusAfter,
    });
    if (!result.ok) {
      return result.code === "invalid"
        ? typedFailure(locale, "invalid", t("reply.invalid"))
        : typedFailure(locale, "not_found");
    }
    refresh(locale, member.buildingId);
    const board = member.role === "board";
    return {
      ok: true as const,
      message: board
        ? t("reply.sentTo", {
            name: result.authorName,
            units: result.authorUnits,
            hasUnits: result.authorUnits ? "yes" : "no",
          })
        : t("reply.sentOwner"),
      nextId: board ? await nextUnreadRequestId(member, input.data.requestId) : null,
    };
  });
}

/** Status or category from the thread header (board). */
export async function updateRequestAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = UpdateRequestInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const result = await updateRequest(board, {
      requestId: input.data.requestId,
      status: input.data.status,
      category: input.data.category,
    });
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, board.buildingId);
    const t = await getTranslations({ locale, namespace: "Inbox" });
    return { ok: true as const, message: t("thread.updated") };
  });
}

/** The unread dot clears after the thread was 2 s in view (04-screens § 11). */
export async function markReadAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = MarkReadInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const member = await requireMember(input.data.buildingId);
    const result = await markRequestRead(member, input.data.requestId);
    if (!result.ok) return typedFailure(locale, "not_found");
    refresh(locale, member.buildingId);
    return { ok: true as const };
  });
}

/** "Načíst dalších 20" (C§20): the next keyset page with the same filters. */
export async function loadMoreRequestsAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; items: ClientRequestRow[]; nextCursor: string | null } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = LoadMoreRequestsInput.safeParse(raw);
  // A tampered cursor is refused like the drive's (QA-04), not read as page 1.
  if (!input.success || !decodeCursor(input.data.cursor)) return typedFailure(locale, "invalid");
  return typedGuarded(locale, async () => {
    const member = await requireMember(input.data.buildingId);
    const page = await listRequests(
      member,
      filtersOf(member.role, input.data.search),
      input.data.cursor,
    );
    return { ok: true as const, items: page.items.map(toClientRow), nextCursor: page.nextCursor };
  });
}

/**
 * [Nové oznámení] → [Zveřejnit] (US-15): published at once for every member.
 * With `draftId` an assistant's draft is published (edited) instead.
 */
export async function publishAnnouncementAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; message: string } | InboxFailure> {
  const locale = asLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Announcements" });
  const input = PublishAnnouncementInput.safeParse(raw);
  if (!input.success) {
    return {
      ...(await typedFailure(locale, "invalid")),
      fields: issuesOf(input.error, {
        title: t("form.titleError"),
        body: t("form.bodyError"),
        validUntil: t("form.dateError"),
      }),
    };
  }
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    const published = await publishAnnouncement(board, {
      title: input.data.title,
      body: input.data.body,
      validUntil: input.data.validUntil,
      ...(input.data.draftId ? { draftId: input.data.draftId } : {}),
    });
    if (!published) return typedFailure(locale, "not_found", t("drafts.gone"));
    refresh(locale, board.buildingId);
    return { ok: true as const, message: t("form.published") };
  });
}

/** [Zahodit] on an assistant's draft (M6): the board only. */
export async function discardDraftAction(
  rawLocale: unknown,
  raw: unknown,
): Promise<{ ok: true; message: string } | ActionFailure> {
  const locale = asLocale(rawLocale);
  const input = DiscardDraftInput.safeParse(raw);
  if (!input.success) return typedFailure(locale, "invalid");
  const t = await getTranslations({ locale, namespace: "Announcements" });
  return typedGuarded(locale, async () => {
    const board = await requireBoard(input.data.buildingId);
    if (!(await discardAnnouncementDraft(board, input.data.draftId))) {
      return typedFailure(locale, "not_found", t("drafts.gone"));
    }
    refresh(locale, board.buildingId);
    return { ok: true as const, message: t("drafts.discarded") };
  });
}
