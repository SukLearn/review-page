import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Host-mode development server. Defaults match the original setup (Vite on 3000, API on
// 4000); override them when those ports are taken, e.g. by the Docker stack:
//   VITE_PORT=3100 API_PROXY_TARGET=http://localhost:4100 npm run dev
// changeOrigin must stay false: the string shorthand ("/api": target) implies true, which
// rewrites Host to the API's address so the API's same-origin check (Origin vs Host)
// rejected every login and save made through the dev server with 403.
const apiProxy = {
  target: process.env.API_PROXY_TARGET || "http://localhost:4000",
  changeOrigin: false,
};
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.VITE_PORT) || 3000,
    proxy: {
      "/api": apiProxy,
      "/uploads": apiProxy,
    },
  },
});
