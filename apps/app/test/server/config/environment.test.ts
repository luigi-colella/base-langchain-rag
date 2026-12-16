import { describe, expect, it } from 'vitest'
import { DEFAULT_CHAT_MODEL, validateEnvironment } from '../../../src/server/config/environment.js'
import { parseRateLimit } from '../../../src/server/config/rate-limit.js'

const REQUIRED = { POSTGRES_PASSWORD: 'secret', GOOGLE_API_KEY: 'key' }

describe('validateEnvironment', () => {
  it('applies the defaults', () => {
    const environment = validateEnvironment(REQUIRED)
    expect(environment).toMatchObject({
      API_HOST: '0.0.0.0',
      API_PORT: 8000,
      TRUST_PROXY: 'loopback',
      RATE_LIMIT_API: '600/minute',
      RATE_LIMIT_UPLOADS: '30/minute',
      POSTGRES_HOST: 'localhost',
      POSTGRES_PORT: 5432,
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
      DOCUMENTS_STUCK_AFTER_SECONDS: 900,
      INGEST_CONCURRENCY: 1,
      INGEST_MAX_ATTEMPTS: 5,
      INGEST_TIMEOUT_SECONDS: 300,
      FAKE_AI_MODELS: false,
      CHAT_MODEL: DEFAULT_CHAT_MODEL,
      RETRIEVAL_MIN_SIMILARITY: 0.6,
      RETRIEVAL_TOP_K: 6,
      LANGSMITH_TRACING: false,
    })
  })

  it('converts numbers and treats an empty variable as unset', () => {
    const environment = validateEnvironment({ ...REQUIRED, API_PORT: '9000', REDIS_PORT: '', RETRIEVAL_TOP_K: '3' })
    expect(environment.API_PORT).toBe(9000)
    expect(environment.REDIS_PORT).toBe(6379)
    expect(environment.RETRIEVAL_TOP_K).toBe(3)
  })

  it('keeps only the declared variables', () => {
    expect(validateEnvironment({ ...REQUIRED, PATH: '/usr/bin' })).not.toHaveProperty('PATH')
  })

  it.each([
    ['true', true],
    ['1', true],
    ['YES', true],
    ['on', true],
    ['false', false],
    ['0', false],
    ['no', false],
    ['off', false],
  ])('reads %s as %s', (value, expected) => {
    expect(validateEnvironment({ ...REQUIRED, LANGSMITH_TRACING: value }).LANGSMITH_TRACING).toBe(expected)
  })

  it('refuses a value that is not a boolean', () => {
    expect(() => validateEnvironment({ ...REQUIRED, LANGSMITH_TRACING: 'maybe' })).toThrow(
      'LANGSMITH_TRACING must be a boolean value',
    )
  })

  it('names every invalid variable', () => {
    expect(() =>
      validateEnvironment({ ...REQUIRED, API_PORT: '70000', RATE_LIMIT_API: 'often', RETRIEVAL_MIN_SIMILARITY: '2' }),
    ).toThrow(
      /API_PORT must not be greater than 65535.*RATE_LIMIT_API must be a rate limit such as 30\/minute.*RETRIEVAL_MIN_SIMILARITY must not be greater than 1/,
    )
  })

  it('requires the database password', () => {
    expect(() => validateEnvironment({ GOOGLE_API_KEY: 'key' })).toThrow('POSTGRES_PASSWORD should not be empty')
  })

  describe('FM-65: GOOGLE_API_KEY not set', () => {
    it('refuses to start with the real models, naming GOOGLE_API_KEY', () => {
      expect(() => validateEnvironment({ POSTGRES_PASSWORD: 'secret' })).toThrow(
        'Invalid configuration: GOOGLE_API_KEY is required unless FAKE_AI_MODELS is true',
      )
      expect(() => validateEnvironment({ POSTGRES_PASSWORD: 'secret', FAKE_AI_MODELS: 'false' })).toThrow(
        'GOOGLE_API_KEY',
      )
    })

    it('starts without it with the fake models', () => {
      const environment = validateEnvironment({ POSTGRES_PASSWORD: 'secret', FAKE_AI_MODELS: 'true' })
      expect(environment.FAKE_AI_MODELS).toBe(true)
      expect(environment.GOOGLE_API_KEY).toBeUndefined()
    })
  })
})

describe('parseRateLimit', () => {
  it.each([
    ['30/minute', { limit: 30, ttl: 60_000 }],
    ['5 / second', { limit: 5, ttl: 1_000 }],
    ['100/hour', { limit: 100, ttl: 3_600_000 }],
    ['1000/day', { limit: 1000, ttl: 86_400_000 }],
  ])('reads %s', (value, expected) => {
    expect(parseRateLimit(value)).toEqual(expected)
  })

  it.each(['0/minute', 'often', '30/fortnight', '30 per minute'])('refuses %s', (value) => {
    expect(() => parseRateLimit(value)).toThrow(`not a rate limit such as '30/minute': '${value}'`)
  })
})
