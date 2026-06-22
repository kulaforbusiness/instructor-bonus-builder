import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Import the engine/adapters TypeScript sources directly from the workspace.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@core24/bonus-engine": fileURLToPath(new URL("../../packages/engine/src/index.ts", import.meta.url)),
      "@core24/bonus-adapters": fileURLToPath(new URL("../../packages/adapters/src/index.ts", import.meta.url)),
    },
  },
});
