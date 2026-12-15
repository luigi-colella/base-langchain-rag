import { defineConfig, devices } from '@playwright/test'

// Records the demo video (demo/README.md) against a running stack that answers with Gemini.
// DEMO_BASE_URL points it at another address than the compose stack's; DEMO_CHROMIUM at a Chromium
// to use instead of the one Playwright installs.
export default defineConfig({
  testDir: 'demo',
  testMatch: '*.demo.ts',
  outputDir: 'test-results/demo',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.DEMO_BASE_URL ?? 'http://localhost',
    // render.ts adds an 80-pixel caption band below the app: the video is 1280x720.
    viewport: { width: 1280, height: 640 },
    video: { mode: 'on', size: { width: 1280, height: 640 } },
    trace: 'off',
    actionTimeout: 30_000,
    launchOptions: process.env.DEMO_CHROMIUM ? { executablePath: process.env.DEMO_CHROMIUM } : {},
  },
})
