import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// The screenshot tests and the end-to-end tests are separate npm packages, and Playwright refuses
// to be loaded from two of them, so each has its own copy of the browser error guard
// (docs/development/testing.md#browser-error-guard). This test keeps the copies identical.

const FRONTEND = join(import.meta.dirname, '..', '..')

test('the screenshot and the end-to-end tests have the same browser error guard', () => {
  const visual = readFileSync(join(FRONTEND, 'tests', 'visual', 'guard.ts'), 'utf8')
  const endToEnd = readFileSync(join(FRONTEND, '..', '..', 'test-e2e', 'support', 'guard.ts'), 'utf8')

  expect(endToEnd).toBe(visual)
})
