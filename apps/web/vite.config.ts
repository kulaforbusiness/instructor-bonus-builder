import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Import the engine/adapters TypeScript sources directly from the workspace.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@bonus-builder/engine": fileURLToPath(new URL("../../packages/engine/src/index.ts", import.meta.url)),
      "@bonus-builder/adapters": fileURLToPath(new URL("../../packages/adapters/src/index.ts", import.meta.url)),
    },
  },
});
