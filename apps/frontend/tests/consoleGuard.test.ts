import { describe, expect, test } from 'vitest'
import { expectConsoleMessage, recordConsole, takeUnexpected } from './consoleGuard.ts'

describe('the console guard', () => {
  test('keeps the console errors and warnings that no test expects, formatted', () => {
    recordConsole('error', ['Cannot read %s of %o', 'title', null])
    recordConsole('warn', ['deprecated'])

    expect(takeUnexpected()).toEqual(['console.error: Cannot read title of null', 'console.warn: deprecated'])
    expect(takeUnexpected()).toEqual([])
  })

  test('lets a test log a message it declared', () => {
    expectConsoleMessage(/^The stream closed/)

    recordConsole('error', ['The stream closed early'])
    recordConsole('error', ['Something else'])

    expect(takeUnexpected()).toEqual(['console.error: Something else'])
  })

  test('records what a test logs through the console', () => {
    console.error('logged by the guard test')

    expect(takeUnexpected()).toEqual(['console.error: logged by the guard test'])
  })
})
