import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// /api calls go to the FastAPI server, so the login cookie works without extra setup
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { allowedHosts: true, proxy: { "/api": "http://127.0.0.1:8000" } },
});
