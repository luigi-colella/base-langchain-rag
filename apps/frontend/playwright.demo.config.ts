import { defineConfig, devices } from '@playwright/test'

// Records the demo video (demo/README.md) against a running stack that answers with Gemini.
// DEMO_BASE_URL points it at another address than the compose stack's.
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
    viewport: { width: 1280, height: 720 },
    video: { mode: 'on', size: { width: 1280, height: 720 } },
    trace: 'off',
  },
})
