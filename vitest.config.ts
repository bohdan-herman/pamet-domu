import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * The Prisma client is generated for workerd, which imports its query
 * compiler as `*.wasm?module` (a compiled WebAssembly.Module). Node cannot
 * import that, so tests compile the same file themselves.
 */
function wasmModule(): Plugin {
  const query = "?module";
  return {
    name: "wasm-module",
    enforce: "pre",
    load(id) {
      if (!id.endsWith(`.wasm${query}`)) return null;
      const file = JSON.stringify(id.slice(0, -query.length));
      return `import { readFileSync } from "node:fs";\nexport default new WebAssembly.Module(readFileSync(${file}));`;
    },
  };
}

const src = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  plugins: [wasmModule()],
  resolve: {
    alias: {
      "@": src,
      "server-only": fileURLToPath(new URL("./tests/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      include: ["src/server/**/*.ts", "src/i18n/**/*.ts"],
      exclude: ["src/generated/**"],
      reporter: ["text-summary", "lcov"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.{ts,tsx}"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: [
            "tests/db/**/*.test.ts",
            "tests/integration/**/*.test.ts",
            "tests/security/**/*.test.ts",
          ],
          environment: "node",
          globalSetup: ["tests/support/db-global-setup.ts"],
          // One database, shared settings (the context key): run files one by one.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        // The QA matrix (docs/qa/crud-and-filters.md) on its own database
        // (pamet_domu_qa): failing tests there pin open defects.
        extends: true,
        test: {
          name: "qa",
          include: ["tests/qa/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/qa/support/qa-global-setup.ts"],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        // M3.9 evals: run by hand (pnpm eval:*), never in CI; the live mode
        // calls paid APIs and needs the user's approval (docs/evals.md).
        extends: true,
        test: {
          name: "evals",
          include: ["tests/evals/**/*.eval.ts"],
          environment: "node",
          globalSetup: ["tests/support/db-global-setup.ts"],
          fileParallelism: false,
          testTimeout: 1_800_000,
          hookTimeout: 600_000,
        },
      },
    ],
  },
});
