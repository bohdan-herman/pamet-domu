// QA rerun — forged load-more cursors after the QA-04 fix. The drive, the
// inbox and the Ask history decode `{ t, id }` with zod (`z.iso.datetime()`,
// `z.uuid()`) and answer an undecodable cursor with no page. A cursor that
// decodes but names an instant Postgres cannot hold must end the same way,
// never as a database error (500).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listConversationsPage } from "@/server/dal/conversations";
import { decodeCursor, encodeCursor, listDocuments } from "@/server/dal/documents";
import { listRequests } from "@/server/dal/requests";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  insertDocument,
  viewerOf,
  type QaBuilding,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

let b: QaBuilding;
beforeAll(async () => {
  b = await createQaBuilding();
  await insertDocument(b, { title: "Stanovy" });
});

// Year 0000 is a valid ISO-8601 instant (zod and JS Date accept it);
// Postgres has no year 0: "date/time field value out of range".
const yearZero = encodeCursor({ t: "0000-01-01T00:00:00Z", id: randomUUID() });
const farFuture = encodeCursor({ t: "9999-12-31T23:59:59Z", id: randomUUID() });

describe("rerun: forged but well-formed cursors", () => {
  it("a cursor far in the future pages from the newest row, under RLS (no error)", async () => {
    const page = await listDocuments(viewerOf(b, "owner"), {}, decodeCursor(farFuture));
    expect(page.items.map((d) => d.title)).toEqual(["Stanovy"]);
  });
});

describe("QA-15 a cursor at year 0000 is a database error, not an empty page", () => {
  it("drive load-more: refused at decoding, or an empty page", async () => {
    const cursor = decodeCursor(yearZero);
    const outcome =
      cursor === null
        ? "refused"
        : await listDocuments(boardOf(b), {}, cursor).then(
            (page) => (page.items.length === 0 && page.nextCursor === null ? "empty" : "rows"),
            () => "database error",
          );
    expect(["refused", "empty"]).toContain(outcome);
  });

  it("inbox load-more", async () => {
    await expect(
      listRequests(boardOf(b), { status: null, category: null }, yearZero),
    ).resolves.toEqual({ items: [], nextCursor: null });
  });

  it("Ask history", async () => {
    await expect(listConversationsPage(viewerOf(b, "owner"), yearZero)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
