import { describe, expect, it } from 'vitest'
import { isQuotaExhausted } from '../../../src/server/rag/quota.js'

describe('isQuotaExhausted', () => {
  it('recognises an HTTP 429 of the AI service', () => {
    expect(isQuotaExhausted(Object.assign(new Error('Too Many Requests'), { status: 429 }))).toBe(true)
  })

  it("recognises LangChain's rate limit error", () => {
    expect(isQuotaExhausted(Object.assign(new Error('rate limit'), { lc_error_code: 'MODEL_RATE_LIMIT' }))).toBe(true)
  })

  it('looks through the causes', () => {
    const cause = Object.assign(new Error('quota'), { status: 429 })
    expect(isQuotaExhausted(new Error('wrapped', { cause: new Error('again', { cause }) }))).toBe(true)
  })

  it('rejects other errors, also with a cycle of causes', () => {
    const error: Error & { cause?: unknown } = new Error('boom')
    error.cause = error
    expect(isQuotaExhausted(error)).toBe(false)
    expect(isQuotaExhausted(Object.assign(new Error('server'), { status: 500 }))).toBe(false)
    expect(isQuotaExhausted('text')).toBe(false)
    expect(isQuotaExhausted(null)).toBe(false)
  })
})
