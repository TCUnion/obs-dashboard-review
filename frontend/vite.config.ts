import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Bind IPv4 localhost explicitly. Default "localhost" resolved to IPv6 ::1 only on
    // this machine, so OBS CEF browser sources (which reach the dashboard/overlays over
    // IPv4 127.0.0.1) got their /ws upgrade refused → overlays loaded but showed no data.
    // 127.0.0.1 keeps it localhost-only (per the app's same-origin lock) while serving IPv4.
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:4000", changeOrigin: false },
      "/ws": { target: "ws://127.0.0.1:4000", ws: true, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
