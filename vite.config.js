import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite config with a small dev proxy to bypass YouTube CORS while developing locally.
export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      strict: false,
    },
    proxy: {
      "/proxy/youtube": {
        target: "https://www.youtube.com",
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/proxy\/youtube/, ""),
      },
    },
  },
});
