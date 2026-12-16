import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Local rule: every module under src/server must start with
 * `import "server-only"` so it can never end up in a client bundle
 * (CLAUDE.md conventions, roadmap M0.1).
 */
const requireServerOnly = {
  meta: {
    type: "problem",
    messages: { missing: 'Server modules must import "server-only".' },
    schema: [],
  },
  create(context) {
    return {
      Program(program) {
        const guarded = program.body.some(
          (node) => node.type === "ImportDeclaration" && node.source.value === "server-only",
        );
        if (!guarded) context.report({ node: program, messageId: "missing" });
      },
    };
  },
};

const prismaOnlyInDataLayer = {
  patterns: [
    {
      group: ["@/generated/*", "**/generated/prisma/**", "@prisma/*", "prisma"],
      message: "Prisma is used only in src/server/db and src/server/dal (CLAUDE.md rule 4).",
    },
  ],
  paths: [{ name: "pg", message: "Database drivers are used only in src/server/db." }],
};

/**
 * Base UI's overlays weigh 24–29 KB gzip each and load on first use
 * (src/components/ui/on-demand.tsx, docs/perf.md § M8): only the on-demand
 * modules may import them.
 */
const baseUiOnDemand = {
  group: ["@base-ui/*"],
  message:
    "Import Base UI only in a *-popup.tsx or *-sheet.tsx module loaded through OnDemand or WhenOpened (docs/perf.md § M8).",
};
const dbClientPath = {
  name: "@/server/db/client",
  message:
    "Database clients are created in src/server/db (withUser/withJob) and for Better Auth in src/server/auth only.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    ".open-next/**",
    ".wrangler/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "src/generated/**",
    "next-env.d.ts",
    "cloudflare-env.d.ts",
    "docs/**",
    "public/pdfjs/**", // pdf.js build copied at install (scripts/copy-pdfjs.ts)
  ]),
  {
    rules: {
      "no-restricted-properties": [
        "error",
        { property: "$queryRawUnsafe", message: "Use the $queryRaw tagged template (ADR 0003)." },
        {
          property: "$executeRawUnsafe",
          message: "Use the $executeRaw tagged template (ADR 0003).",
        },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { ignoreRestSiblings: true, argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", "worker.ts"],
    ignores: ["src/server/db/**", "src/server/dal/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [...prismaOnlyInDataLayer.patterns, baseUiOnDemand],
          paths: [...prismaOnlyInDataLayer.paths, dbClientPath],
        },
      ],
    },
  },
  {
    files: ["src/**/*-popup.tsx", "src/**/*-sheet.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { ...prismaOnlyInDataLayer, paths: [...prismaOnlyInDataLayer.paths, dbClientPath] },
      ],
    },
  },
  {
    // Better Auth needs its own auth_svc client; nothing else outside the data layer may open one.
    files: ["src/server/auth/session.ts", "src/server/auth/better-auth.ts"],
    rules: { "no-restricted-imports": ["error", prismaOnlyInDataLayer] },
  },
  {
    files: ["src/server/**/*.ts"],
    plugins: { local: { rules: { "require-server-only": requireServerOnly } } },
    rules: { "local/require-server-only": "error" },
  },
]);
