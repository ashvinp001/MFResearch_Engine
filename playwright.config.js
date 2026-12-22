// Browser tests for the Goal Planner page on the website. Start the site and the local engine stub first
// (see e2e/README in the spec file header); this config does not start them.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  outputDir: "./e2e/results",
  use: {
    baseURL: process.env.PLANNER_BASE_URL || "http://localhost:5180",
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
  },
  reporter: [["list"]],
});
