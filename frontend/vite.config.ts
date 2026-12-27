import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = "http://localhost:8000";

export default defineConfig({
  base: "/static/app/",
  plugins: [react()],
  build: { outDir: "../src/api/static/app", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
  server: { proxy: { "/api": api, "/health": api } },
  test: { environment: "jsdom" },
});
