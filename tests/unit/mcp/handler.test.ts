// The /mcp pipeline (M6.2, ADR 0010) with the token check and the data layer
// stubbed: both protocol eras are served (a 2025 `initialize` and a
// 2026-07-28 `server/discover` client), tools carry rule-12 metadata and are
// filtered by role, writes ask for `requests:write` with a step-up challenge,
// and a refused member, a rate limit, the daily cap and a foreign Origin are
// answered before any tool runs.
import { beforeEach, describe, expect, it, vi } from "vitest";

const RESOURCE = "https://pamet.example.org/mcp";
const BUILDING = "0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11";
const USER = "6f1d1d36-0f4a-4b0e-9a8e-8f7f3c1f2a11";
const DOC = "8a0e2f63-0c7b-4f7a-9f4e-3f6f0a1d2b33";
const CHUNK = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

const state = vi.hoisted(() => ({
  claims: {} as Record<string, unknown>,
  caller: null as null | Record<string, unknown>,
  limited: false,
  calls: [] as { fn: string; args: unknown[] }[],
}));

class AccessError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

vi.mock("@better-auth/mcp", () => ({
  requireMcpAuth:
    (_auth: unknown, handler: (req: Request, claims: unknown) => Promise<Response>) =>
    (req: Request) =>
      handler(req, state.claims),
}));
vi.mock("@/server/auth/session", () => ({ getOAuthServerAuth: () => ({}) }));
vi.mock("@/server/auth/guards", () => ({
  AccessError,
  requireMcpCaller: async (token: unknown) => {
    state.calls.push({ fn: "requireMcpCaller", args: [token] });
    if (!state.caller) throw new AccessError("not_found");
    return state.caller;
  },
}));
vi.mock("@/server/platform/env", () => ({
  getEnv: () => ({
    MCP_RESOURCE_URL: RESOURCE,
    BETTER_AUTH_URL: "https://pamet.example.org",
    DB_CONTEXT_HMAC_KEY: "a".repeat(64),
    EMBEDDINGS: "fake",
    RETRIEVAL_MIN_SIMILARITY: 0.5,
    RL_MCP: { limit: async () => ({ success: !state.limited }) },
    RL_CHAT: { limit: async () => ({ success: true }) },
  }),
}));
vi.mock("@/server/retrieval/embed", () => ({
  fakeEmbedder: async (texts: string[]) => texts.map(() => [0.1, 0.2]),
  workersAiEmbedder: () => undefined,
}));
vi.mock("@/server/dal/retrieval", () => ({
  RETRIEVAL_LIMIT: 8,
  searchPassages: async (...args: unknown[]) => {
    state.calls.push({ fn: "searchPassages", args });
    return [
      {
        chunkId: CHUNK,
        documentId: DOC,
        title: "Stanovy",
        docType: "bylaws",
        documentDate: "2021-05-01",
        visibility: "owners",
        unitLabel: null,
        superseded: false,
        pageFrom: 3,
        pageTo: 3,
        charStart: 0,
        charEnd: 10,
        heading: null,
        text: "Čl. 14  Práva a povinnosti\n vlastníků ".repeat(40),
        pageTexts: null,
        similarity: 0.8,
        ftsRank: 0.1,
        score: 1,
      },
    ];
  },
  getSourceText: async () => null,
}));
vi.mock("@/server/dal/documents", () => ({
  decodeCursor: () => null,
  listDocuments: async () => ({ items: [], nextCursor: null }),
}));
vi.mock("@/server/dal/registers", () => ({
  listResolutions: async () => [],
  getResolution: async () => null,
  listObligations: async (...args: unknown[]) => {
    state.calls.push({ fn: "listObligations", args });
    return [];
  },
}));
vi.mock("@/server/dal/requests", () => ({
  createRequest: async (...args: unknown[]) => {
    state.calls.push({ fn: "createRequest", args });
    return { ok: true, requestId: "5d6e7f80-1a2b-4c3d-9e4f-5a6b7c8d9e0f" };
  },
}));
vi.mock("@/server/dal/announcements", () => ({
  createAnnouncementDraft: async () => ({ id: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" }),
}));

const { handleMcpRequest, MCP_DAILY_CALLS } = await import("@/server/mcp/handler");
const { MAX_RESULT_CHARS } = await import("@/server/mcp/results");

const MODERN = "2026-07-28";
const envelope = {
  "io.modelcontextprotocol/protocolVersion": MODERN,
  "io.modelcontextprotocol/clientInfo": { name: "unit-test", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

function modern(method: string, params: Record<string, unknown> = {}, name?: string) {
  return new Request(RESOURCE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": MODERN,
      "Mcp-Method": method,
      ...(name ? { "Mcp-Name": name } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: envelope } }),
  });
}

function legacy(method: string, params: Record<string, unknown> = {}, origin?: string) {
  return new Request(RESOURCE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(origin ? { Origin: origin } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

const callTool = (name: string, args: Record<string, unknown>) =>
  handleMcpRequest(modern("tools/call", { name, arguments: args }, name));

interface ToolInfo {
  name: string;
  title?: string;
  annotations?: Record<string, boolean>;
  outputSchema?: unknown;
}

/** A JSON body, or the one `data:` event of a 2025-style SSE answer. */
async function json(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const data = text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "null");
  return JSON.parse(data) as Record<string, unknown>;
}

function owner(scopes = ["documents:read"]) {
  return {
    userId: USER,
    buildingId: BUILDING,
    membershipId: "m",
    role: "owner",
    unitIds: [],
    mcpConnectionId: "c",
    clientId: "https://client.example.org/meta.json",
    scopes,
    dayCalls: 1,
  };
}

beforeEach(() => {
  state.claims = {
    sub: USER,
    azp: "https://client.example.org/meta.json",
    scope: "documents:read",
    building_id: BUILDING,
    iat: 1_800_000_000,
    exp: 1_800_003_600,
  };
  state.caller = owner();
  state.limited = false;
  state.calls = [];
});

describe("protocol eras", () => {
  it("serves a 2025 client through stateless initialize", async () => {
    const response = await handleMcpRequest(
      legacy("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "legacy", version: "1" },
      }),
    );
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.result).toMatchObject({ serverInfo: { name: "pamet-domu" } });
  });

  it("answers a 2026-07-28 server/discover probe", async () => {
    const response = await handleMcpRequest(modern("server/discover"));
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(JSON.stringify(body.result)).toContain("pamet-domu");
    expect(JSON.stringify(body.result)).toContain(MODERN);
  });
});

describe("tools/list", () => {
  it("gives every tool a title, rule-12 hints and an output schema; owners see no board tool", async () => {
    const body = await json(await handleMcpRequest(modern("tools/list")));
    const tools = (body.result as { tools: ToolInfo[] }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_request",
      "fetch",
      "get_resolution",
      "list_deadlines",
      "list_documents",
      "list_resolutions",
      "search",
    ]);
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean");
      expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
      expect(tool.outputSchema, tool.name).toBeDefined();
    }
    const create = tools.find((t) => t.name === "create_request");
    expect(create?.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
  });

  it("shows draft_announcement to the board", async () => {
    state.caller = { ...owner(), role: "board" };
    const body = await json(await handleMcpRequest(modern("tools/list")));
    const names = (body.result as { tools: ToolInfo[] }).tools.map((t) => t.name);
    expect(names).toContain("draft_announcement");
  });
});

describe("tools/call", () => {
  it("search returns structured results within the size cap, as the member", async () => {
    const response = await callTool("search", { query: "Kdo opravuje okna?" });
    const body = await json(response);
    const result = body.result as {
      structuredContent: { results: { id: string; url: string }[]; notice: string };
      content: { text: string }[];
    };
    expect(result.structuredContent.results[0]).toMatchObject({
      id: CHUNK,
      url: `https://pamet.example.org/cs/b/${BUILDING}/documents/${DOC}?page=3`,
    });
    expect(result.structuredContent.notice).toMatch(/data/);
    expect(result.content[0]?.text.length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    const search = state.calls.find((c) => c.fn === "searchPassages");
    expect(search?.args[0]).toMatchObject({ userId: USER, buildingId: BUILDING });
  });

  it("fetch of an id the member may not see is not found", async () => {
    const body = await json(await callTool("fetch", { id: DOC }));
    expect(body.result).toMatchObject({ isError: true });
    expect(JSON.stringify(body.result)).toMatch(/Not found/);
  });

  it("list_deadlines asks for open ones up to the horizon", async () => {
    const body = await json(await callTool("list_deadlines", { withinDays: 90 }));
    expect(body.result).toMatchObject({ structuredContent: { deadlines: [], truncated: false } });
    const call = state.calls.find((c) => c.fn === "listObligations");
    expect(call?.args[1]).toMatchObject({ openOnly: true });
  });

  it("create_request without requests:write is a 403 step-up challenge", async () => {
    const response = await callTool("create_request", {
      subject: "Kola",
      body: "Smí se kola nechávat v chodbě?",
      idempotencyKey: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    });
    expect(response.status).toBe(403);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain("requests:write");
    expect(challenge).toContain("/.well-known/oauth-protected-resource/mcp");
    expect(state.calls.some((c) => c.fn === "createRequest")).toBe(false);
  });

  it("create_request with requests:write creates it in the member's name", async () => {
    state.claims.scope = "documents:read requests:write";
    state.caller = owner(["documents:read", "requests:write"]);
    const body = await json(
      await callTool("create_request", {
        subject: "Kola",
        body: "Smí se kola nechávat v chodbě?",
        idempotencyKey: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      }),
    );
    expect(body.result).toMatchObject({
      structuredContent: { requestId: "5d6e7f80-1a2b-4c3d-9e4f-5a6b7c8d9e0f" },
    });
    const call = state.calls.find((c) => c.fn === "createRequest");
    expect(call?.args[0]).toMatchObject({ userId: USER, mcpConnectionId: "c" });
    expect(call?.args[1]).toMatchObject({ category: "question" });
  });

  it("rejects input outside the schema", async () => {
    const body = await json(await callTool("search", { query: "x".repeat(501) }));
    expect(JSON.stringify(body)).toMatch(/error|isError/);
    expect(state.calls.some((c) => c.fn === "searchPassages")).toBe(false);
  });
});

describe("before any tool runs", () => {
  it("refuses a member without a live grant with 401 invalid_token", async () => {
    state.caller = null;
    const response = await handleMcpRequest(modern("tools/list"));
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    expect(response.headers.get("WWW-Authenticate")).toContain(
      'resource_metadata="https://pamet.example.org/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it("passes the token's user, building, client and issue time to the live check", async () => {
    await handleMcpRequest(modern("tools/list"));
    expect(state.calls[0]?.args[0]).toEqual({
      userId: USER,
      buildingId: BUILDING,
      clientId: "https://client.example.org/meta.json",
      scopes: ["documents:read"],
      issuedAt: 1_800_000_000,
    });
  });

  it("refuses a token without a building claim", async () => {
    delete state.claims.building_id;
    expect((await handleMcpRequest(modern("tools/list"))).status).toBe(401);
  });

  it("answers 429 when rate limited or over the daily cap", async () => {
    state.limited = true;
    expect((await handleMcpRequest(modern("tools/list"))).status).toBe(429);
    state.limited = false;
    state.caller = { ...owner(), dayCalls: MCP_DAILY_CALLS + 1 };
    expect((await handleMcpRequest(modern("tools/list"))).status).toBe(429);
  });

  it("rejects a browser request from a foreign origin", async () => {
    const response = await handleMcpRequest(legacy("tools/list", {}, "https://evil.example"));
    expect(response.status).toBe(403);
    expect(state.calls).toEqual([]);
  });
});
