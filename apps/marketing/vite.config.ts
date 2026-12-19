import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Static marketing site for alojaneo.com. No API calls — it only links out to
// the staff app and booking engine. Runs on 5176 so it sits alongside the staff
// app (5173), booking (5174), admin (5175) and API (3001) in dev.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: { port: 5176 },
});
