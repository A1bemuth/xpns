import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  // Tesseract appends the literal language filename to langPath.
  // Hash its directory instead of changing the file name.
  build: {
    rollupOptions: {
      output: {
        assetFileNames: ({ names }) =>
          names.includes("eng.traineddata.gz")
            ? "assets/ocr-[hash]/[name][extname]"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  // Keep the rewritten xpns schema separate from the legacy families database.
  // Must match db:migrate:local in package.json.
  plugins: [
    react(),
    cloudflare({
      configPath: mode === "cloud" ? "wrangler.cloud.jsonc" : "wrangler.jsonc",
      viteEnvironment: { name: "worker" },
      persistState: { path: process.env.XPNS_STATE_PATH ?? ".wrangler/xpns-state" },
    }),
  ],
}));
