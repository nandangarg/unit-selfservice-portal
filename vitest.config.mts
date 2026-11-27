import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // `server-only` throws outside the react-server condition; stub it in tests.
      "server-only": r("./tests/stubs/empty.ts"),
      "@": r("./src"),
    },
  },
  test: { include: ["tests/**/*.test.ts"] },
});
