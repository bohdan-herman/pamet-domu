// What the consent screen grants (M6.4): reading always, requests only
// when ticked, never more than the client asked for.
import { describe, expect, it } from "vitest";
import { grantedScopes, metadataClientHost, requestedScopes } from "@/features/mcp/scopes";

describe("grantedScopes", () => {
  const all = ["documents:read", "requests:write", "offline_access"];

  it("drops requests:write unless the member ticked it", () => {
    expect(grantedScopes(all, false)).toEqual(["documents:read", "offline_access"]);
    expect(grantedScopes(all, true)).toEqual(all);
  });

  it("never grants what was not requested, or anything unknown", () => {
    expect(grantedScopes(["documents:read"], true)).toEqual(["documents:read"]);
    expect(grantedScopes(["openid", "documents:read"], true)).toEqual(["documents:read"]);
  });

  it("reads the scope list from the signed query", () => {
    expect(requestedScopes(new URLSearchParams("scope=documents:read+offline_access"))).toEqual([
      "documents:read",
      "offline_access",
    ]);
    expect(requestedScopes(new URLSearchParams(""))).toEqual([]);
  });
});

describe("metadataClientHost", () => {
  it("names the host of a metadata-document client, nothing for a registered id", () => {
    expect(metadataClientHost("https://claude.ai/oauth/mcp.json")).toBe("claude.ai");
    expect(metadataClientHost("rNdM1x9")).toBeNull();
    expect(metadataClientHost("http://claude.ai/x")).toBeNull();
  });
});
