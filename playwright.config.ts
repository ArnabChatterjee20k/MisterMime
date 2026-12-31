import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Not *.test.ts or *.spec.ts: `bun test` would run those too.
  // Each has its own output folder: a run clears its folder first, also under another run.
  projects: [
    { name: "tests", testMatch: "*.e2e.ts", outputDir: "test-results/tests" },
    { name: "screenshots", testMatch: "screenshots.ts", outputDir: "test-results/screenshots" },
  ],
  fullyParallel: true,
  // Other sessions share this machine.
  workers: 3,
  timeout: 15_000,
  expect: { timeout: 5_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    baseURL: `http://127.0.0.1:${process.env.MIME_DEV_PORT}`,
    timezoneId: "UTC",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  // Port 0 takes any free port, so several worktrees can test at once. Playwright reads the one it got
  // from the server's first line and puts it in MIME_DEV_PORT.
  webServer: {
    command: "bun src/hub/dev/server.ts --port 0 --no-hmr",
    wait: { stdout: /fake data: http:\/\/127\.0\.0\.1:(?<mime_dev_port>\d+)/ },
  },
});
