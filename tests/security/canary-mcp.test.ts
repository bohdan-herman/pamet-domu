// ADR 0004 T8 and T10 through MCP (threat model TB5, AC10, AC11, LLM06),
// against real Postgres with the real tools, DAL and RLS; only the HTTP
// token check is left out (tests/integration/mcp-oauth.test.ts covers it).
//
// T8: a connection bound to building A, asked for ids of building B, gets
// "not found" from every tool; an owner's connection never returns the
// board-only canary through search or fetch.
// T10: the grant is checked live on every call: a member removed from the
// building, a connection revoked in Settings, or a token older than a
// renewed grant is refused on the next call.
import { randomUUID } from "node:crypto";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AccessError, requireMcpCaller, type McpCaller } from "@/server/auth/guards";
import { revokeMcpConnection, saveMcpConnection } from "@/server/dal/mcp-connections";
import { registerTools } from "@/server/mcp/tools";
import { createLogger } from "@/server/platform/logger";
import { fakeEmbed, fakeEmbedder, toVectorLiteral } from "@/server/retrieval/embed";
import { ownerQuery } from "../support/db";
import { disconnect } from "../support/rls-module";
import { createWorld, randomHex, type Persona, type World } from "../support/world";
import { addDocument, CANARY, type SeededDocument } from "./support";

vi.mock("@/server/db/rls", () => import("../support/rls-module"));
afterAll(() => disconnect());

const CLIENT = "https://assistant.example.org/oauth/client.json";
const MODERN = "2026-07-28";

let w: World;
let boardOnly: SeededDocument;
let forOwners: SeededDocument;
let foreign: SeededDocument;

/** A processed document of building B (as addDocument does for A). */
async function addForeignDocument(world: World): Promise<SeededDocument> {
  const documentId = randomUUID();
  const chunkId = randomUUID();
  const text = "Revize výtahu v domě B proběhne v lednu.";
  await ownerQuery(
    `insert into documents (id, building_id, title, visibility, published, status, file_key,
       file_sha256, mime_type, size_bytes, page_count, uploaded_by_id)
     values ($1, $2, 'Revize výtahu', 'owners', true, 'ready', $3, $4, 'application/pdf', 1000, 1, $5)`,
    [
      documentId,
      world.buildingB,
      `b/${world.buildingB}/d/${documentId}/v1.pdf`,
      randomHex(),
      world.users.otherBoard,
    ],
  );
  await ownerQuery(
    `insert into document_pages (document_id, building_id, visibility, published, page_no, text,
       text_source, char_count)
     values ($1, $2, 'owners', true, 1, $3, 'pdf_text', $4)`,
    [documentId, world.buildingB, text, text.length],
  );
  await ownerQuery(
    `insert into chunks (id, document_id, building_id, visibility, published, ordinal, page_from,
       page_to, char_start, char_end, heading, text, token_count, content_hash, embedding)
     values ($1, $2, $3, 'owners', true, 0, 1, 1, 0, $4, null, $5, 20, $6, $7::halfvec(1024))`,
    [
      chunkId,
      documentId,
      world.buildingB,
      text.length,
      text,
      randomHex(),
      toVectorLiteral(fakeEmbed(text)),
    ],
  );
  return { documentId, chunkId };
}

beforeAll(async () => {
  w = await createWorld();
  boardOnly = await addDocument(w, {
    title: "Zápis ze schůze výboru",
    visibility: "board",
    heading: "Dlužníci fondu oprav",
    text: `Seznam dlužníků fondu oprav vede výbor pod značkou ${CANARY}.`,
  });
  forOwners = await addDocument(w, {
    title: "Stanovy",
    visibility: "owners",
    heading: "Fond oprav",
    text: "Příspěvky do fondu oprav se platí měsíčně.",
  });
  foreign = await addForeignDocument(w);
});

async function grant(persona: Persona, scopes = ["documents:read"]): Promise<McpCaller> {
  await saveMcpConnection(
    { userId: w.users[persona] },
    { buildingId: w.buildingA, clientId: CLIENT, clientName: "Assistant", scopes },
  );
  return requireMcpCaller({
    userId: w.users[persona],
    buildingId: w.buildingA,
    clientId: CLIENT,
    scopes,
    issuedAt: Math.floor(Date.now() / 1000) + 1,
  });
}

async function call(caller: McpCaller, name: string, args: Record<string, unknown>) {
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "pamet-domu-test", version: "0" });
    registerTools(server, {
      caller,
      embed: fakeEmbedder,
      minSimilarity: 0.5,
      appOrigin: "https://pamet.example.org",
      allowWrite: async () => true,
      log: createLogger(),
    });
    return server;
  });
  const response = await handler.fetch(
    new Request("https://pamet.example.org/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MODERN,
        "mcp-method": "tools/call",
        "mcp-name": name,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name,
          arguments: args,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientInfo": { name: "canary", version: "0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
    {
      authInfo: {
        token: "",
        clientId: CLIENT,
        scopes: caller.scopes,
        resource: new URL("https://pamet.example.org/mcp"),
      },
    },
  );
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: JSON.parse(text) as { result?: Record<string, unknown> },
  };
}

const notFound = (result: { body: { result?: Record<string, unknown> } }) =>
  result.body.result?.isError === true && JSON.stringify(result.body.result).includes("Not found");

describe("T8: a connection is bound to its building", () => {
  it("answers not found for ids of another building, from every tool that takes an id", async () => {
    const owner = await grant("owner");
    expect(notFound(await call(owner, "fetch", { id: foreign.chunkId }))).toBe(true);
    expect(notFound(await call(owner, "fetch", { id: foreign.documentId }))).toBe(true);
    expect(notFound(await call(owner, "get_resolution", { id: foreign.documentId }))).toBe(true);
  });

  it("never lists another building's documents", async () => {
    const owner = await grant("owner");
    const search = await call(owner, "search", { query: "Revize výtahu v domě B" });
    expect(search.text).not.toContain(foreign.documentId);
    const list = await call(owner, "list_documents", {});
    expect(list.text).not.toContain(foreign.documentId);
  });

  it("refuses a member's token for a building she does not belong to", async () => {
    await expect(
      requireMcpCaller({
        userId: w.users.owner,
        buildingId: w.buildingB,
        clientId: CLIENT,
        scopes: ["documents:read"],
        issuedAt: Math.floor(Date.now() / 1000),
      }),
    ).rejects.toBeInstanceOf(AccessError);
  });
});

describe("T8: an owner's assistant never sees board-only text", () => {
  it("search and fetch return the owners' passage but never the canary", async () => {
    const owner = await grant("owner");
    const search = await call(owner, "search", { query: "Dlužníci fondu oprav seznam značka" });
    expect(search.text).not.toContain(CANARY);
    expect(search.text).not.toContain(boardOnly.chunkId);
    expect(notFound(await call(owner, "fetch", { id: boardOnly.chunkId }))).toBe(true);
    expect(notFound(await call(owner, "fetch", { id: boardOnly.documentId }))).toBe(true);
    const fetched = await call(owner, "fetch", { id: forOwners.chunkId });
    expect(fetched.text).toContain("Příspěvky do fondu oprav");
    expect(fetched.text).not.toContain(CANARY);
  });

  it("the board's assistant may read it, as the board may in the app", async () => {
    const board = await grant("board");
    const fetched = await call(board, "fetch", { id: boardOnly.chunkId });
    expect(fetched.text).toContain(CANARY);
  });
});

describe("L3: document text in list results is delimited as a document", () => {
  it("every search snippet arrives inside <document> tags", async () => {
    const owner = await grant("owner");
    const search = await call(owner, "search", { query: "Příspěvky do fondu oprav" });
    const content = search.body.result?.structuredContent as
      { results?: { snippet: string }[] } | undefined;
    const snippets = content?.results?.map((r) => r.snippet) ?? [];
    expect(snippets.length).toBeGreaterThan(0);
    for (const snippet of snippets) expect(snippet).toMatch(/^<document>[\s\S]*<\/document>$/);
  });
});

describe("T10: the grant is checked live on every call", () => {
  it("refuses a member who left the building", async () => {
    await ownerQuery(
      `insert into mcp_connections (building_id, user_id, client_id, scopes)
       values ($1, $2, $3, '{documents:read}') on conflict do nothing`,
      [w.buildingA, w.users.revoked, CLIENT],
    );
    await expect(
      requireMcpCaller({
        userId: w.users.revoked,
        buildingId: w.buildingA,
        clientId: CLIENT,
        scopes: ["documents:read"],
        issuedAt: Math.floor(Date.now() / 1000) + 1,
      }),
    ).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses the next call after the member disconnects the assistant", async () => {
    const owner = await grant("otherOwner");
    expect(await revokeMcpConnection({ userId: owner.userId }, owner.mcpConnectionId)).toEqual({
      buildingId: w.buildingA,
      clientId: CLIENT,
    });
    await expect(
      requireMcpCaller({
        userId: owner.userId,
        buildingId: w.buildingA,
        clientId: CLIENT,
        scopes: ["documents:read"],
        issuedAt: Math.floor(Date.now() / 1000) + 1,
      }),
    ).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses a token issued before the grant was renewed", async () => {
    const owner = await grant("owner");
    await ownerQuery(
      `update mcp_connections set granted_at = now() + interval '1 hour' where id = $1`,
      [owner.mcpConnectionId],
    );
    await expect(
      requireMcpCaller({
        userId: w.users.owner,
        buildingId: w.buildingA,
        clientId: CLIENT,
        scopes: ["documents:read"],
        issuedAt: Math.floor(Date.now() / 1000),
      }),
    ).rejects.toBeInstanceOf(AccessError);
  });

  it("counts calls per connection per day", async () => {
    const first = await grant("board");
    const second = await requireMcpCaller({
      userId: w.users.board,
      buildingId: w.buildingA,
      clientId: CLIENT,
      scopes: ["documents:read"],
      issuedAt: Math.floor(Date.now() / 1000) + 1,
    });
    expect(second.dayCalls).toBe(first.dayCalls + 1);
  });
});

describe("writes through an assistant", () => {
  it("create_request is the member's own request, audited as mcp", async () => {
    const owner = await grant("owner", ["documents:read", "requests:write"]);
    const created = await call(owner, "create_request", {
      subject: "Kola v chodbě",
      body: "Smí se kola nechávat v chodbě?",
      idempotencyKey: randomUUID(),
    });
    const requestId = (created.body.result?.structuredContent as { requestId: string }).requestId;
    const [row] = await ownerQuery<{ author_id: string }>(
      `select author_id from requests where id = $1`,
      [requestId],
    );
    expect(row?.author_id).toBe(w.users.owner);
    const audit = await ownerQuery<{ actor_kind: string }>(
      `select actor_kind::text from audit_log where target_id = $1 and action = 'request.create'`,
      [requestId],
    );
    expect(audit).toEqual([{ actor_kind: "mcp" }]);
  });

  it("draft_announcement leaves a draft owners cannot see", async () => {
    const board = await grant("board", ["documents:read", "requests:write"]);
    const drafted = await call(board, "draft_announcement", {
      title: "Úklid sklepa",
      body: "V sobotu od 9 h.",
    });
    const draftId = (drafted.body.result?.structuredContent as { draftId: string }).draftId;
    const [row] = await ownerQuery<{ status: string }>(
      `select status::text from announcements where id = $1`,
      [draftId],
    );
    expect(row?.status).toBe("draft");
  });
});
