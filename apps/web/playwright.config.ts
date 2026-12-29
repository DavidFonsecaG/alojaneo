import { defineConfig, devices } from "@playwright/test";

// Browser tests. They start their own API and staff app on separate ports, so
// they can run next to the dev servers, and use the hotel_test database.
//   pnpm test:e2e                       with Playwright's Chromium
//   PW_CHANNEL=msedge pnpm test:e2e     with an installed browser
const API = "http://127.0.0.1:3101";
const WEB = "http://localhost:5183";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: WEB,
    channel: process.env.PW_CHANNEL,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @alojaneo/api exec tsx scripts/e2e-server.ts",
      url: `${API}/health`,
      env: { E2E_API_PORT: "3101" },
    },
    {
      command: "pnpm exec vite --port 5183 --strictPort",
      url: WEB,
      env: { API_PROXY_TARGET: API },
    },
  ],
});
