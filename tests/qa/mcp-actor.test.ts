// QA matrix — the MCP token as an actor (docs/qa § MCP): the tools run the
// same data layer as the member, so each must return exactly what the app
// shows her; writes need the write scope; board tools are absent from an
// owner's token. The tools are registered on a capturing stand-in for the
// SDK server and called directly (no HTTP, no OAuth: tests/integration
// covers those).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "@/server/auth/better-auth";
import type { McpCaller } from "@/server/auth/guards";
import { listDocuments } from "@/server/dal/documents";
import { listObligations, listResolutions } from "@/server/dal/registers";
import { createObligation } from "@/server/dal/registers";
import { listAnnouncementDrafts } from "@/server/dal/announcements";
import { registerTools } from "@/server/mcp/tools";
import { createLogger } from "@/server/platform/logger";
import { fakeEmbedder } from "@/server/retrieval/embed";
import { disconnect } from "../support/rls-module";
import {
  boardOf,
  createQaBuilding,
  insertDocument,
  owner,
  viewerOf,
  type QaBuilding,
  type QaPersona,
} from "./support/fixtures";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

type Handler = (args: Record<string, unknown>) => Promise<{
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { text: string }[];
}>;

function toolsFor(b: QaBuilding, persona: QaPersona, scopes: string[]) {
  const viewer = viewerOf(b, persona);
  const caller: McpCaller = {
    userId: viewer.userId,
    buildingId: viewer.buildingId,
    membershipId: viewer.membershipId,
    role: viewer.role,
    unitIds: viewer.unitIds,
    mcpConnectionId: randomUUID(),
    clientId: "client-qa",
    scopes,
    dayCalls: 1,
  };
  const handlers = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler),
  } as unknown as McpServer;
  registerTools(server, {
    caller,
    embed: fakeEmbedder,
    minSimilarity: 0.5,
    appOrigin: "https://qa.test.invalid",
    allowWrite: async () => true,
    log: createLogger({}, () => undefined),
    now: () => new Date("2026-12-17T10:00:00Z"),
  });
  return { caller, handlers };
}

const READ = [MCP_READ_SCOPE];
const WRITE = [MCP_READ_SCOPE, MCP_WRITE_SCOPE];

let b: QaBuilding;
beforeAll(async () => {
  b = await createQaBuilding();
  await insertDocument(b, { title: "Stanovy", docType: "bylaws" });
  await insertDocument(b, { title: "Výbor", visibility: "board", published: false });
  await insertDocument(b, { title: "Dopis 12", visibility: "unit", unit: "u12" });
  await insertDocument(b, { title: "Dopis 7", visibility: "unit", unit: "u7" });
  await createObligation(boardOf(b), {
    title: "Komíny",
    dueOn: "2026-12-24",
    visibility: "owners",
  });
  await createObligation(boardOf(b), {
    title: "Výpověď",
    dueOn: "2026-12-20",
    visibility: "board",
  });
});

describe("MCP token: reads equal the app's", () => {
  it("list_documents returns the member's drive", async () => {
    for (const persona of ["owner", "board"] as const) {
      const { handlers } = toolsFor(b, persona, READ);
      const result = await handlers.get("list_documents")?.({});
      const items = (result?.structuredContent?.items ?? []) as { id: string }[];
      const app = await listDocuments(viewerOf(b, persona), {}, null);
      expect(items.map((x) => x.id)).toEqual(app.items.map((x) => x.id));
    }
  });

  it("list_documents refuses a tampered cursor", async () => {
    const { handlers } = toolsFor(b, "owner", READ);
    expect((await handlers.get("list_documents")?.({ cursor: "garbage" }))?.isError).toBe(true);
  });

  it("list_deadlines returns the member's open deadlines", async () => {
    for (const persona of ["owner", "board"] as const) {
      const { handlers } = toolsFor(b, persona, READ);
      const result = await handlers.get("list_deadlines")?.({ withinDays: 90 });
      const rows = (result?.structuredContent?.deadlines ?? []) as { id: string }[];
      const app = await listObligations(viewerOf(b, persona), {
        openOnly: true,
        dueBefore: "2027-03-17",
      });
      expect(rows.map((x) => x.id)).toEqual(app.map((x) => x.id));
    }
  });

  it("list_resolutions of an empty log is empty", async () => {
    const { handlers } = toolsFor(b, "owner", READ);
    const result = await handlers.get("list_resolutions")?.({});
    expect(result?.structuredContent?.resolutions).toEqual(
      await listResolutions(viewerOf(b, "owner"), {}),
    );
  });
});

describe("MCP token: writes", () => {
  it("create_request needs the write scope; with it the request is the member's own", async () => {
    const read = toolsFor(b, "owner", READ);
    const key = randomUUID();
    const refused = await read.handlers.get("create_request")?.({
      subject: "Z asistenta",
      body: "Text",
      category: "question",
      idempotencyKey: key,
    });
    expect(refused?.isError).toBe(true);

    const write = toolsFor(b, "owner", WRITE);
    const created = await write.handlers.get("create_request")?.({
      subject: "Z asistenta",
      body: "Text",
      category: "question",
      idempotencyKey: key,
    });
    const requestId = created?.structuredContent?.requestId as string;
    const [row] = await owner<{ author_id: string; actor_kind: string }>(
      `select r.author_id::text, a.actor_kind::text from requests r
         join audit_log a on a.target_id = r.id and a.action = 'request.create'
        where r.id = $1`,
      [requestId],
    );
    expect(row).toEqual({ author_id: b.users.owner, actor_kind: "mcp" });
  });

  it("board tools are absent from an owner's token; a board token leaves a draft only", async () => {
    expect(toolsFor(b, "owner", WRITE).handlers.has("draft_announcement")).toBe(false);
    const board = toolsFor(b, "board", WRITE);
    const draft = await board.handlers.get("draft_announcement")?.({
      title: "Návrh",
      body: "Text",
    });
    expect(draft?.structuredContent?.status).toBe("draft");
    expect((await listAnnouncementDrafts(boardOf(b))).map((d) => d.title)).toEqual(["Návrh"]);
    const read = toolsFor(b, "board", READ);
    expect(
      (await read.handlers.get("draft_announcement")?.({ title: "x", body: "y" }))?.isError,
    ).toBe(true);
  });
});
