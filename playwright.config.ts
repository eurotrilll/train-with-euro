import { defineConfig, devices } from "@playwright/test";

/* Browser tests: the real app in demo mode (no Supabase needed), clicked through like a client and the coach.
   npm run e2e   (starts the app on port 5180 by itself) */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:5180",
    trace: "off",
    ...devices["iPhone 13"],
    browserName: "chromium",
    // skips the opening animation; opening.spec.ts turns motion back on
    contextOptions: { reducedMotion: "reduce" },
  },
  webServer: {
    command: "npx vite --port 5180 --strictPort",
    url: "http://localhost:5180",
    reuseExistingServer: !process.env.CI,
    // demo mode: make sure no Supabase settings leak in from the environment
    env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
  },
});
