import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // `next dev` would otherwise write a managed AGENTS.md into the repository
  // root on every run; CLAUDE.md is this project's agent guide.
  agentRules: false,
  experimental: { agentUpgrade: false, agentFeedback: false },
  // No paid image optimisation on Workers (architecture § 11).
  images: { unoptimized: true },
  // The MCP SDK picks its runtime shims by export condition; the server build
  // resolves "node", which pulls in ajv (≈ 420 KB, code generation that
  // workerd forbids). The Worker gets the workerd shims (cfworker validator).
  turbopack: {
    resolveAlias: {
      "@modelcontextprotocol/server/_shims":
        "./node_modules/@modelcontextprotocol/server/dist/shimsWorkerd.mjs",
    },
  },
  // The Prisma CLI is a dev tool, but tracing follows @prisma/client's peer
  // dependency on it and OpenNext would upload its ~30 MB of engines and
  // query compilers for every database. The Worker needs only the generated
  // client (src/generated/prisma).
  outputFileTracingExcludes: {
    "*": [
      "node_modules/prisma/**",
      "node_modules/.pnpm/prisma@*/**",
      "node_modules/.pnpm/@prisma+engines@*/**",
    ],
  },
};

// Local Cloudflare bindings (wrangler.jsonc, .dev.vars) for `next dev`.
initOpenNextCloudflareForDev();

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
