import { defineConfig } from '@playwright/test'

// Screenshot tests (ADR-0037). They run only in the official Playwright image, whose fonts and
// rendering are the same on every machine: start them with `npm run visual` (or
// `npm run visual:update` to accept new screenshots), never with a browser of this machine.
if (process.env.PLAYWRIGHT_BROWSERS_PATH !== '/ms-playwright') {
  throw new Error('Screenshot tests run in the Playwright image: use `npm run visual`.')
}

const browser = {
  browserName: 'chromium' as const,
  locale: 'en-US',
  timezoneId: 'UTC',
  deviceScaleFactor: 1,
  contextOptions: { reducedMotion: 'reduce' as const },
}

export default defineConfig({
  testDir: 'visual',
  testMatch: '**/*.visual.ts',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  expect: {
    // `threshold` is the per-pixel colour difference to ignore. Playwright's default, 0.2, misses
    // a change to the page behind an open modal: its backdrop dims the page, so the difference
    // shrinks. A label changed behind a dialog fails from 0.125 down and passes from 0.14 up;
    // 0.1 keeps a margin and the rendering in the pinned image gives no false positives at it.
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css', threshold: 0.1 },
  },
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...browser, viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...browser, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
})
