import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    cloudflare({
      configPath: mode === "cloud" ? "wrangler.cloud.jsonc" : "wrangler.jsonc",
      viteEnvironment: { name: "worker" },
      persistState: process.env.XPNS_STATE_PATH ? { path: process.env.XPNS_STATE_PATH } : undefined,
    }),
  ],
}));
