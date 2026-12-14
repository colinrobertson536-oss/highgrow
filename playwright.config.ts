import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Browser tests run the built app against a throwaway data folder with every
// service key blanked: they can't touch your real leads, send email or spend
// money on a provider.
const PORT = 47831;
// The config is loaded again in each worker; only the first load makes the folder.
process.env.HIGHGROW_E2E_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), "highgrow-e2e-"));

export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/teardown.ts",
  // One database behind one server: tests take turns.
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run build && npm start",
    url: `http://127.0.0.1:${PORT}/dashboard`,
    // Never reuse a running server: it might be holding real data.
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      HOST: "127.0.0.1",
      NITRO_HOST: "127.0.0.1",
      PORT: String(PORT),
      HIGHGROW_DATA_DIR: process.env.HIGHGROW_E2E_DIR,
      GOOGLE_MAPS_API_KEY: "",
      MAILGUN_API_KEY: "",
      RESEND_API_KEY: "",
      LOVABLE_API_KEY: "",
    },
  },
});
