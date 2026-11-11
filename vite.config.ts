import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react(), cloudflare({ persistState: process.env.XPNS_STATE_PATH ? { path: process.env.XPNS_STATE_PATH } : undefined })],
});
