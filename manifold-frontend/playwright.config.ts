import { defineConfig, devices } from "@playwright/test"

const skipBuild = process.env.PLAYWRIGHT_SKIP_BUILD === "1"

const commandEnv: Record<string, string> = {}
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) {
    commandEnv[key] = value
  }
}
commandEnv.VITE_API_BASE_URL = process.env.VITE_API_BASE_URL ?? "/api"
commandEnv.VITE_STORAGE_ORIGINS =
  process.env.VITE_STORAGE_ORIGINS ??
  "http://localhost:8333,http://127.0.0.1:8333"

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: skipBuild
      ? "npm run preview -- --port 4173 --strictPort"
      : "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    env: commandEnv,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
})
