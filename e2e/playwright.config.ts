import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running stack (nothing is started from here).
 *
 *   E2E_BASE_URL        web origin, the same as the API's APP_URL (default http://localhost:3000)
 *   MAILPIT_URL         Mailpit API for verification emails (default http://localhost:8025)
 *   E2E_CHANNEL         optional browser channel, e.g. "chrome" to use an installed Chrome
 *   E2E_CHROMIUM_PATH   optional path to a Chromium/Chrome executable
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const channel = process.env.E2E_CHANNEL;
const executablePath = process.env.E2E_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }], ["github"]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(channel ? { channel } : {}),
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
});
