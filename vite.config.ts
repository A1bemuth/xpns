import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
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
