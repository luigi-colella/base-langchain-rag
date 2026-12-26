import { format } from 'node:util'
import { afterEach, beforeEach, vi } from 'vitest'

// A console error or warning that no test asserts is a regression nobody sees
// (docs/development/testing.md#browser-error-guard): the test that caused it fails. A test that provokes
// one on purpose declares it first.

const LEVELS = ['error', 'warn'] as const

let expected: RegExp[] = []
let unexpected: string[] = []

/** Let the current test log a console error or warning that matches `pattern`. */
export function expectConsoleMessage(pattern: RegExp): void {
  expected.push(pattern)
}

/** Record a console call; one that no test expects is kept for the end of the test. */
export function recordConsole(level: string, args: unknown[]): void {
  const message = format(...args)
  if (!expected.some((pattern) => pattern.test(message))) {
    unexpected.push(`console.${level}: ${message}`)
  }
}

/** The unexpected console calls since the last call, which starts a new record. */
export function takeUnexpected(): string[] {
  const taken = unexpected
  expected = []
  unexpected = []
  return taken
}

/** Fail every test that logs a console error or warning it did not expect. */
export function installConsoleGuard(): void {
  let spies: { mockRestore: () => void }[] = []
  beforeEach(() => {
    takeUnexpected()
    spies = LEVELS.map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        recordConsole(level, args)
      }),
    )
  })
  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore()
    }
    const messages = takeUnexpected()
    if (messages.length > 0) {
      throw new Error(`The test logged to the console:\n${messages.join('\n')}`)
    }
  })
}
