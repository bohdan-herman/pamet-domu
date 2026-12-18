import "server-only";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

/**
 * The transport @better-auth/cimd fetches Client ID Metadata Documents (and
 * a client's `jwks_uri`) with (ADR 0010, M6.1). Its Node transport resolves
 * DNS once and pins the address, which Workers cannot do: there is no DNS
 * API and no socket-level fetch. On Workers the platform is the boundary
 * instead: an outbound fetch leaves from Cloudflare's edge, cannot reach a
 * private network, a loopback address or an IP literal of ours, and with
 * `global_fetch_strictly_public` (wrangler.jsonc) not even this Worker's
 * own zone. This function adds what is ours to enforce before the request:
 *
 * - https only, default port, no credentials in the URL;
 * - a DNS host name with a public suffix shape: no IP literals, no
 *   `localhost`, single-label, `.local`, `.internal`, `.localhost`,
 *   `.home.arpa`, `.test`, `.invalid` or `.example` names;
 * - GET or HEAD only, redirects never followed (a 3xx reaches the plugin,
 *   which rejects anything but 200/304);
 * - a 5 s time cap on top of the plugin's own and a 64 KiB body cap read
 *   as a stream (the plugin then applies its 5 KiB document limit).
 */
export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BYTES = 64 * 1024;

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".test",
  ".invalid",
  ".example",
  ".lan",
  ".intranet",
  ".corp",
];

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export class UnsafeMetadataUrlError extends Error {
  constructor(reason: string) {
    super(`metadata URL refused: ${reason}`);
    this.name = "UnsafeMetadataUrlError";
  }
}

/** Why a metadata URL may not be fetched, or null when it may. */
export function metadataUrlProblem(url: URL): string | null {
  if (url.protocol !== "https:") return "not https";
  if (url.username || url.password) return "credentials in URL";
  if (url.port !== "") return "non-default port";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || /^[\d.]+$/.test(host) || /^0x/i.test(host)) return "IP literal";
  if (!host.includes(".")) return "single-label host";
  if (host === "localhost" || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return "non-public host";
  }
  if (!/^[a-z0-9.-]+$/.test(host)) return "unexpected characters in host";
  return null;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new UnsafeMetadataUrlError("response too large");
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new UnsafeMetadataUrlError("response too large");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function createWorkersMetadataFetch(
  fetchImpl: typeof fetch = fetch,
): ClientMetadataResourceFetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const problem = metadataUrlProblem(url);
    if (problem) throw new UnsafeMetadataUrlError(problem);
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") throw new UnsafeMetadataUrlError("method");

    const timeout = AbortSignal.timeout(CIMD_TIMEOUT_MS);
    const response = await fetchImpl(url, {
      method,
      headers: init?.headers,
      redirect: "manual",
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
    const nullBody = method === "HEAD" || NULL_BODY_STATUSES.has(response.status);
    const body = nullBody ? null : await readCapped(response, CIMD_MAX_BYTES);
    return new Response(body, { status: response.status, headers: response.headers });
  };
}
