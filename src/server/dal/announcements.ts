import "server-only";
import type { BoardViewer, BuildingMember } from "@/server/auth/guards";
import { withUser } from "@/server/db/rls";
import { audit } from "./audit";

/** The board's announcements (US-15): every member of the building reads them (RLS). */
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

/** Publishes at once, in the board member's own name (RLS), with an audit entry. */
export async function publishAnnouncement(
  board: BoardViewer,
  input: { title: string; body: string; validUntil: string | null },
): Promise<{ id: string }> {
  return withUser(board, async (tx) => {
    const created = await tx.announcement.create({
      data: {
        buildingId: board.buildingId,
        authorId: board.userId,
        title: input.title,
        body: input.body,
        validUntil: input.validUntil ? new Date(`${input.validUntil}T00:00:00Z`) : null,
      },
      select: { id: true },
    });
    await audit(tx, {
      buildingId: board.buildingId,
      action: "announcement.publish",
      target: { type: "announcement", id: created.id },
    });
    return created;
  });
}
