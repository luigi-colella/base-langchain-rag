import { test as base, expect, type Page } from '@playwright/test'

// Errors in the browser that no test asserts are regressions nobody sees
// (docs/development/testing.md#browser-error-guard): a console error or warning, an uncaught exception or a
// request that never got a response fails the test. A test that provokes one on purpose declares it
// with `browserErrors.expect(pattern)`.

/** Logged by the browser for every HTTP error status; the app shows those, and tests assert them. */
const HTTP_ERROR_STATUS = /^Failed to load resource: the server responded with a status of \d{3}\b/

/** A request the page dropped itself: a navigation away, or a stream it closed. */
const ABORTED = 'net::ERR_ABORTED'

export class BrowserErrors {
  private readonly expected: RegExp[] = []
  private readonly unexpected: string[] = []

  /** Let the test cause a browser error that matches `pattern`. */
  expect(pattern: RegExp): void {
    this.expected.push(pattern)
  }

  /** Every browser error of `page` that no test expects, from now on. */
  watch(page: Page): void {
    page.on('console', (message) => {
      const type = message.type()
      if ((type === 'error' || type === 'warning') && !HTTP_ERROR_STATUS.test(message.text())) {
        this.record(`console.${type}: ${message.text()}`)
      }
    })
    page.on('pageerror', (error) => {
      this.record(`uncaught: ${error.stack ?? error.message}`)
    })
    page.on('requestfailed', (request) => {
      const failure = request.failure()?.errorText ?? 'failed'
      if (failure !== ABORTED) {
        this.record(`request failed: ${request.method()} ${request.url()} (${failure})`)
      }
    })
  }

  /** The errors that no test expects. */
  get errors(): readonly string[] {
    return this.unexpected
  }

  private record(error: string): void {
    if (!this.expected.some((pattern) => pattern.test(error))) {
      this.unexpected.push(error)
    }
  }
}

/** Playwright's `test`, failing any test whose pages report an error that it did not expect. */
export const test = base.extend<{ browserErrors: BrowserErrors }>({
  browserErrors: [
    async ({ context }, use) => {
      const errors = new BrowserErrors()
      for (const page of context.pages()) {
        errors.watch(page)
      }
      context.on('page', (page) => {
        errors.watch(page)
      })
      await use(errors)
      expect(errors.errors, 'errors in the browser that the test did not expect').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
