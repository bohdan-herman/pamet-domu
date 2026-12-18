import "server-only";
import type { BuildingMember } from "@/server/auth/guards";
import { withUser } from "@/server/db/rls";
import { audit } from "./audit";

/**
 * The board's announcements (US-15): every member of the building reads the
 * published ones; drafts an assistant left (MCP, M6) are the board's (RLS).
 */
export interface AnnouncementDto {
  id: string;
  title: string;
  body: string;
  authorName: string;
  validUntil: string | null; // ISO date
  publishedAt: Date;
}

/**
 * Newest first. `currentOn` (a Prague day) leaves out those whose
 * "valid until" has passed: the home shows only current ones.
 */
export async function listAnnouncements(
  viewer: BuildingMember,
  options: { limit?: number; currentOn?: string } = {},
): Promise<AnnouncementDto[]> {
  const rows = await withUser(viewer, (tx) =>
    tx.announcement.findMany({
      where: {
        buildingId: viewer.buildingId,
        status: "published",
        ...(options.currentOn
          ? {
              OR: [
                { validUntil: null },
                { validUntil: { gte: new Date(`${options.currentOn}T00:00:00Z`) } },
              ],
            }
          : {}),
      },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      take: options.limit ?? 100,
      select: {
        id: true,
        title: true,
        body: true,
        authorName: true,
        validUntil: true,
        publishedAt: true,
      },
    }),
  );
  return rows.map((a) => ({
    ...a,
    validUntil: a.validUntil?.toISOString().slice(0, 10) ?? null,
  }));
}

export type BoardMember = BuildingMember & { role: "board" };

export interface AnnouncementDraftDto {
  id: string;
  title: string;
  body: string;
  draftedAt: Date;
}

const dateOrNull = (isoDate: string | null) => (isoDate ? new Date(`${isoDate}T00:00:00Z`) : null);

/**
 * Publishes at once, in the board member's own name (RLS), with an audit
 * entry. With `draftId` the draft becomes the announcement (edited text,
 * the publisher as author); null when the draft is gone (discarded or
 * published by someone else meanwhile).
 */
export async function publishAnnouncement(
  board: BoardMember,
  input: { title: string; body: string; validUntil: string | null; draftId?: string },
): Promise<{ id: string } | null> {
  return withUser(board, async (tx) => {
    const content = {
      authorId: board.userId,
      title: input.title,
      body: input.body,
      validUntil: dateOrNull(input.validUntil),
    };
    let id: string;
    if (input.draftId) {
      const { count } = await tx.announcement.updateMany({
        where: { id: input.draftId, buildingId: board.buildingId, status: "draft" },
        data: { ...content, status: "published", publishedAt: new Date() },
      });
      if (count === 0) return null;
      id = input.draftId;
    } else {
      ({ id } = await tx.announcement.create({
        data: { buildingId: board.buildingId, ...content },
        select: { id: true },
      }));
    }
    await audit(tx, {
      buildingId: board.buildingId,
      action: "announcement.publish",
      target: { type: "announcement", id },
      metadata: { fromDraft: input.draftId !== undefined },
    });
    return { id };
  });
}

/**
 * A draft from the board member's assistant (MCP `draft_announcement`):
 * nobody but the board sees it until a board member publishes it in the
 * app. Audited (actor_kind mcp through the signed context).
 */
export async function createAnnouncementDraft(
  board: BoardMember,
  input: { title: string; body: string },
): Promise<{ id: string }> {
  return withUser(board, async (tx) => {
    const created = await tx.announcement.create({
      data: {
        buildingId: board.buildingId,
        authorId: board.userId,
        title: input.title,
        body: input.body,
        status: "draft",
      },
      select: { id: true },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: "announcement.draft",
      target: { type: "announcement", id: created.id },
    });
    return created;
  });
}

/** The building's drafts, newest first (the board's announcements page). */
export async function listAnnouncementDrafts(board: BoardMember): Promise<AnnouncementDraftDto[]> {
  const rows = await withUser(board, (tx) =>
    tx.announcement.findMany({
      where: { buildingId: board.buildingId, status: "draft" },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, title: true, body: true, publishedAt: true },
    }),
  );
  return rows.map(({ publishedAt, ...draft }) => ({ ...draft, draftedAt: publishedAt }));
}

/** Discards a draft; false when it is no longer there. */
export async function discardAnnouncementDraft(
  board: BoardMember,
  draftId: string,
): Promise<boolean> {
  return withUser(board, async (tx) => {
    const { count } = await tx.announcement.deleteMany({
      where: { id: draftId, buildingId: board.buildingId, status: "draft" },
    });
    if (count === 0) return false;
    await audit(tx, {
      buildingId: board.buildingId,
      action: "announcement.discard",
      target: { type: "announcement", id: draftId },
    });
    return true;
  });
}
