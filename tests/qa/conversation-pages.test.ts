// QA GAP-3 — the Ask history: keyset pages on (last_message_at desc, id
// desc), so ties keep one order, every conversation is reachable exactly
// once, and a cursor never shows someone else's conversations.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listConversationsPage } from "@/server/dal/conversations";
import { disconnect } from "../support/rls-module";
import { createQaBuilding, owner, viewerOf, type QaBuilding } from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

describe("conversation history pages (GAP-3)", () => {
  let b: QaBuilding;
  const mine: string[] = [];
  beforeAll(async () => {
    b = await createQaBuilding();
    const add = async (persona: "owner" | "owner2", at: string) => {
      const [row] = await owner<{ id: string }>(
        `insert into conversations (building_id, user_id, title, last_message_at)
         values ($1, $2, 'Q', $3::timestamptz) returning id::text`,
        [b.id, b.users[persona], at],
      );
      return row?.id as string;
    };
    // five at the same instant (ties), two later, one of someone else's
    for (let i = 0; i < 5; i++) mine.push(await add("owner", "2026-12-01T10:00:00Z"));
    mine.push(await add("owner", "2026-12-02T10:00:00Z"));
    mine.push(await add("owner", "2026-12-03T10:00:00Z"));
    await add("owner2", "2026-12-04T10:00:00Z");
  });

  it("walks every conversation once, newest first, ties by id", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof listConversationsPage>> = await listConversationsPage(
        viewerOf(b, "owner"),
        cursor,
        2,
      );
      seen.push(...page.items.map((c) => c.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(pages).toBe(4);
    expect(new Set(seen).size).toBe(7);
    const tied = mine.slice(0, 5).sort().reverse();
    expect(seen).toEqual([mine[6], mine[5], ...tied]);
  });

  it("a cursor is no key to someone else's history", async () => {
    const first = await listConversationsPage(viewerOf(b, "owner"), null, 2);
    const theirs = await listConversationsPage(viewerOf(b, "owner2"), first.nextCursor, 30);
    expect(theirs.items).toEqual([]);
  });

  it("a forged cursor yields no rows, never page 1 again (cf. QA-04)", async () => {
    const page = await listConversationsPage(viewerOf(b, "owner"), "not-a-cursor", 30);
    expect(page).toEqual({ items: [], nextCursor: null });
  });
});
