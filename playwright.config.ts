import { defineConfig, devices } from "@playwright/test";

/**
 * Tests in real browsers against the built server and `mochi_test`:
 * `pnpm db:up && pnpm build && pnpm test.ui`. Each worker starts its own server
 * (tests/ui/support/server.ts). Do not run next to the integration tests, which wipe the database.
 */
const browsers = { chromium: devices["Desktop Chrome"], firefox: devices["Desktop Firefox"] };
const viewports = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844 } };

export default defineConfig({
  testDir: "./tests/ui",
  globalSetup: "./tests/ui/support/global-setup.ts",
  fullyParallel: true,
  // a test with four people signs each of them in and loads some twenty pages
  timeout: 60_000,
  // each worker brings its own server with its own database connections
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  // a retry gives a trace, it does not turn a flaky test into a green run
  failOnFlakyTests: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { trace: "retain-on-failure" },
  projects: Object.entries(browsers).flatMap(([browser, device]) =>
    Object.entries(viewports).map(([size, viewport]) => ({
      name: `${browser}-${size}`,
      use: { ...device, viewport },
    })),
  ),
});
