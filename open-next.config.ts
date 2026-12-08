import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache: every page is personalised and rendered per request
// (nonce-based CSP needs dynamic rendering), so there is nothing to store
// (ADR 0001).
export default defineCloudflareConfig();
