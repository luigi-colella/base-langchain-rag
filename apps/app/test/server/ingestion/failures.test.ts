import { describe, expect, it } from 'vitest'
import { MAX_MESSAGE_LENGTH, permanentFailureReason } from '../../../src/server/ingestion/failures.js'
import { UnsupportedMarkdownError } from '../../../src/server/markdown/support.js'

function httpError(status: number, message = 'refused'): Error {
  return Object.assign(new Error(message), { status })
}

describe('permanentFailureReason', () => {
  it('reads unsupported Markdown as permanent', () => {
    expect(permanentFailureReason(new UnsupportedMarkdownError([{ name: 'table', line: 3 }]))).toBe(
      'This document contains Markdown that is not supported yet: table (line 3). Delete it, change these parts of the file and upload it again.',
    )
  })

  it.each([400, 403, 413])('reads a client error %i as permanent, through the causes', (status) => {
    expect(permanentFailureReason(new Error('wrapped', { cause: httpError(status, 'Input too long.') }))).toBe(
      'The embedding service refused this document: Input too long.',
    )
  })

  it('shortens a long explanation', () => {
    expect(permanentFailureReason(httpError(400, 'x'.repeat(500)))).toHaveLength(
      'The embedding service refused this document: '.length + MAX_MESSAGE_LENGTH,
    )
  })

  it.each([408, 429, 500, 503])('reads status %i as transient', (status) => {
    expect(permanentFailureReason(httpError(status))).toBeNull()
  })

  it.each([new Error('socket hang up'), 'not an error', null])('reads anything else as transient: %s', (error) => {
    expect(permanentFailureReason(error)).toBeNull()
  })
})
