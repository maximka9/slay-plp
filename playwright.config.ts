import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "http://localhost:3179";

export default defineConfig({
  testDir: "./e2e",
  use: { ...devices["Desktop Edge"], channel: process.env.E2E_BROWSER_CHANNEL, baseURL },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: "node node_modules/next/dist/bin/next start -H localhost -p 3179",
    url: baseURL,
    env: { APP_ORIGIN: baseURL },
    reuseExistingServer: false,
  },
});
