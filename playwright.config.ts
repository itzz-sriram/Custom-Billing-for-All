import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT || 3099);
const baseURL = `http://localhost:${port}`;

let testDbUrl = process.env.TEST_DATABASE_URL || "";
if (!testDbUrl && process.env.DATABASE_URL) {
  const u = new URL(process.env.DATABASE_URL);
  u.pathname = "/universal_billing_test";
  testDbUrl = u.toString();
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npx next dev -p ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      ...(testDbUrl ? { DATABASE_URL: testDbUrl, TEST_DATABASE_URL: testDbUrl } : {}),
      UB_DEMO_MODE: "1",
    },
  },
});
