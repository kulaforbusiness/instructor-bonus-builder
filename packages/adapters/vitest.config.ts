import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@core24/bonus-engine": new URL("../engine/src/index.ts", import.meta.url).pathname,
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
