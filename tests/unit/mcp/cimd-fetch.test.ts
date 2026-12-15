// The Workers-safe transport for Client ID Metadata Documents (M6.1, threat
// model TB5 S): https to public DNS names only, GET/HEAD only, redirects
// never followed, a time cap and a streamed size cap.
import { describe, expect, it, vi } from "vitest";
import {
  CIMD_MAX_BYTES,
  createWorkersMetadataFetch,
  metadataUrlProblem,
  UnsafeMetadataUrlError,
} from "@/server/mcp/cimd-fetch";

describe("metadataUrlProblem", () => {
  it.each([
    ["https://claude.ai/oauth/mcp-client.json", null],
    ["https://client.example.org/meta.json", null],
    ["http://client.example.org/meta.json", "not https"],
    ["https://user:pw@client.example.org/meta.json", "credentials in URL"],
    ["https://client.example.org:8443/meta.json", "non-default port"],
    ["https://127.0.0.1/meta.json", "IP literal"],
    ["https://10.0.0.8/meta.json", "IP literal"],
    ["https://[::1]/meta.json", "IP literal"],
    ["https://0x7f000001/meta.json", "IP literal"],
    ["https://localhost/meta.json", "single-label host"],
    ["https://intranet/meta.json", "single-label host"],
    ["https://printer.local/meta.json", "non-public host"],
    ["https://metadata.google.internal/meta.json", "non-public host"],
    ["https://app.localhost/meta.json", "non-public host"],
    ["https://router.home.arpa/meta.json", "non-public host"],
  ])("%s → %s", (url, problem) => {
    expect(metadataUrlProblem(new URL(url))).toBe(problem);
  });
});

describe("createWorkersMetadataFetch", () => {
  const ok = (body: string, init: ResponseInit = {}) =>
    vi.fn(async () => new Response(body, { status: 200, ...init }));

  it("fetches without following redirects and passes the body through", async () => {
    const fetchImpl = ok('{"client_id":"https://client.example.org/meta.json"}');
    const fetcher = createWorkersMetadataFetch(fetchImpl as unknown as typeof fetch);
    const response = await fetcher("https://client.example.org/meta.json", {
      headers: { Accept: "application/json" },
    });
    expect(await response.json()).toEqual({ client_id: "https://client.example.org/meta.json" });
    const init = (fetchImpl.mock.calls[0] as unknown as [URL, RequestInit])[1];
    expect(init.redirect).toBe("manual");
    expect(init.method).toBe("GET");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("hands a redirect back to the plugin unfollowed", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(null, { status: 302, headers: { Location: "https://x.example.org" } }),
    );
    const response = await createWorkersMetadataFetch(fetchImpl as unknown as typeof fetch)(
      "https://client.example.org/meta.json",
    );
    expect(response.status).toBe(302);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses unsafe URLs and methods before any request", async () => {
    const fetchImpl = ok("{}");
    const fetcher = createWorkersMetadataFetch(fetchImpl as unknown as typeof fetch);
    await expect(fetcher("https://127.0.0.1/meta.json")).rejects.toBeInstanceOf(
      UnsafeMetadataUrlError,
    );
    await expect(
      fetcher("https://client.example.org/meta.json", { method: "POST" }),
    ).rejects.toBeInstanceOf(UnsafeMetadataUrlError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stops reading a body over the cap, declared or streamed", async () => {
    const big = "x".repeat(CIMD_MAX_BYTES + 1);
    const declared = ok("{}", { headers: { "Content-Length": String(CIMD_MAX_BYTES + 1) } });
    await expect(
      createWorkersMetadataFetch(declared as unknown as typeof fetch)("https://c.example.org/m"),
    ).rejects.toThrow(/too large/);
    const streamed = ok(big);
    await expect(
      createWorkersMetadataFetch(streamed as unknown as typeof fetch)("https://c.example.org/m"),
    ).rejects.toThrow(/too large/);
  });
});
