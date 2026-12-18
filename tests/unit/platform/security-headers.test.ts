import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  uploadOriginOf,
  createNonce,
  cspNonce,
  securityHeaders,
} from "@/server/platform/security-headers";

describe("createNonce", () => {
  it("returns 128 random bits in base64url", () => {
    const nonces = new Set(Array.from({ length: 50 }, createNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});

describe("cspNonce", () => {
  it("reads the nonce back from the policy", () => {
    const nonce = createNonce();
    expect(cspNonce(contentSecurityPolicy(nonce, { https: true }))).toBe(nonce);
  });

  it("is undefined without a policy or a nonce", () => {
    expect(cspNonce(null)).toBeUndefined();
    expect(cspNonce("default-src 'self'")).toBeUndefined();
  });
});

describe("contentSecurityPolicy", () => {
  const csp = contentSecurityPolicy("n0nce", { https: true });
  const directives = new Map(
    csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]),
  );

  it("allows scripts and styles only by nonce", () => {
    expect(directives.get("script-src")).toBe("'self' 'nonce-n0nce' 'strict-dynamic'");
    expect(directives.get("style-src")).toBe("'self' 'nonce-n0nce'");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("forbids framing, plugins and foreign form targets", () => {
    expect(directives.get("frame-ancestors")).toBe("'none'");
    expect(directives.get("object-src")).toBe("'none'");
    expect(directives.get("form-action")).toBe("'self'");
    expect(directives.get("base-uri")).toBe("'self'");
    expect(directives.get("default-src")).toBe("'self'");
  });

  it("frames only Cloudflare's Turnstile challenge", () => {
    expect(directives.get("frame-src")).toBe("https://challenges.cloudflare.com");
  });

  it("connects only to itself, plus the exact upload origin when there is one", () => {
    expect(directives.get("connect-src")).toBe("'self'");
    const origin = "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com";
    const withUploads = contentSecurityPolicy("n", { https: true, uploadOrigin: origin });
    expect(withUploads).toContain(`connect-src 'self' ${origin};`);
  });

  it("runs workers (pdf.js) from its own origin only", () => {
    expect(directives.get("worker-src")).toBe("'self'");
  });

  it("upgrades insecure requests only on https", () => {
    expect(directives.has("upgrade-insecure-requests")).toBe(true);
    expect(contentSecurityPolicy("n", { https: false })).not.toContain("upgrade-insecure-requests");
  });
});

describe("uploadOriginOf", () => {
  const account = "0123456789abcdef0123456789abcdef";

  it("names the EU S3 endpoint of the account in presigned mode", () => {
    expect(
      uploadOriginOf({
        R2_UPLOAD_MODE: "presigned",
        R2_ACCOUNT_ID: account,
        R2_JURISDICTION: "eu",
      }),
    ).toBe(`https://${account}.eu.r2.cloudflarestorage.com`);
    expect(
      uploadOriginOf({
        R2_UPLOAD_MODE: "presigned",
        R2_ACCOUNT_ID: account,
        R2_JURISDICTION: "default",
      }),
    ).toBe(`https://${account}.r2.cloudflarestorage.com`);
  });

  it("is null in worker mode or with a placeholder account", () => {
    expect(
      uploadOriginOf({ R2_UPLOAD_MODE: "worker", R2_ACCOUNT_ID: account, R2_JURISDICTION: "eu" }),
    ).toBeNull();
    expect(
      uploadOriginOf({
        R2_UPLOAD_MODE: "presigned",
        R2_ACCOUNT_ID: "TODO(user)",
        R2_JURISDICTION: "eu",
      }),
    ).toBeNull();
  });
});

describe("securityHeaders", () => {
  it("sets the baseline headers and HSTS on https only", () => {
    const https = securityHeaders({ https: true });
    expect(https).toMatchObject({
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
      "Cross-Origin-Opener-Policy": "same-origin",
    });
    expect(https["Permissions-Policy"]).toContain("camera=()");
    expect(securityHeaders({ https: false })).not.toHaveProperty("Strict-Transport-Security");
  });
});
