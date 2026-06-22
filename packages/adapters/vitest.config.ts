import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@bonus-builder/engine": new URL("../engine/src/index.ts", import.meta.url).pathname,
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
