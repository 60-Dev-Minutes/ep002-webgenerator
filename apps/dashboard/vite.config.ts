import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In dev, the API Worker (wrangler dev on :8787) serves /api and /preview; Vite proxies to it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { "/api": "http://localhost:8787", "/preview": "http://localhost:8787" } },
  build: { outDir: "dist", sourcemap: false, emptyOutDir: true },
});
