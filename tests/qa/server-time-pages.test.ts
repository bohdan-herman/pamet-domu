// QA rerun — keyset pages over the columns the database now owns (migration
// 20261217100400_db_owned_columns: a BEFORE INSERT trigger sets created_at,
// requests.last_activity_at and announcements.published_at with
// clock_timestamp() whenever app_user inserts). Rows are created through
// the real data layer, in parallel, so several land in one millisecond;
// every list must still walk each row exactly once in its SQL order, and a
// client-sent time must not decide where a row sorts.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createUpload, decodeCursor, listDocuments } from "@/server/dal/documents";
import { createRequest, listRequests } from "@/server/dal/requests";
import { disconnect } from "../support/rls-module";
import { randomHex } from "../support/world";
import { boardOf, createQaBuilding, owner, viewerOf, type QaBuilding } from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const ROWS = 45;
let b: QaBuilding;

beforeAll(async () => {
  b = await createQaBuilding();
  await Promise.all(
    Array.from({ length: ROWS }, (_, i) =>
      createUpload(boardOf(b), {
        title: `Sken ${i}`,
        sizeBytes: 1000,
        sha256: randomHex(),
        visibility: "owners",
      }),
    ),
  );
  await Promise.all(
    Array.from({ length: ROWS }, (_, i) =>
      createRequest(viewerOf(b, i % 2 ? "owner" : "owner2"), {
        subject: `Dotaz ${i}`,
        category: "other",
        body: "Text",
        idempotencyKey: randomUUID(),
      }),
    ),
  );
});

async function walk<T extends { id: string }>(
  page: (cursor: string | null) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<{ ids: string[]; sizes: number[] }> {
  const ids: string[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  do {
    const result = await page(cursor);
    ids.push(...result.items.map((x) => x.id));
    sizes.push(result.items.length);
    cursor = result.nextCursor;
  } while (cursor && sizes.length < 10);
  return { ids, sizes };
}

describe("rerun: lists over server-owned timestamps", () => {
  it("every upload got the server's time", async () => {
    const [row] = await owner<{ n: string; recent: string }>(
      `select count(*)::text as n,
              count(*) filter (where created_at > now() - interval '5 minutes')::text as recent
         from documents where building_id = $1`,
      [b.id],
    );
    expect(Number(row?.n)).toBe(ROWS);
    expect(Number(row?.recent)).toBe(ROWS);
  });

  it("drive: [20, 20, 5], each upload once, in SQL order (created_at desc, id desc)", async () => {
    const { ids, sizes } = await walk((cursor) =>
      listDocuments(viewerOf(b, "board"), {}, cursor ? decodeCursor(cursor) : null),
    );
    expect(sizes).toEqual([20, 20, 5]);
    const expected = await owner<{ id: string }>(
      "select id::text from documents where building_id = $1 order by created_at desc, id desc",
      [b.id],
    );
    expect(ids).toEqual(expected.map((r) => r.id));
  });

  it("inbox: [20, 20, 5], each request once, in SQL order (last_activity_at desc, id desc)", async () => {
    const { ids, sizes } = await walk((cursor) =>
      listRequests(boardOf(b), { status: null, category: null }, cursor),
    );
    expect(sizes).toEqual([20, 20, 5]);
    const expected = await owner<{ id: string }>(
      "select id::text from requests where building_id = $1 order by last_activity_at desc, id desc",
      [b.id],
    );
    expect(ids).toEqual(expected.map((r) => r.id));
  });
});
