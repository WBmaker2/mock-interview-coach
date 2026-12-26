import { defineConfig, devices } from "@playwright/test";

// GITHUB_ACTIONS 빌드는 /mock-interview-coach/ base를 쓰므로 E2E_BASE_PATH로 맞춰 실행한다.
const basePath = process.env.E2E_BASE_PATH ?? "";
const origin = `http://127.0.0.1:4325${basePath}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: origin,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run preview",
    url: `${origin}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
