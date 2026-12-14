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
    ],
  },
});
