/**
 * Rate limits written as `<requests>/<unit>`, such as `30/minute` (docs/architecture.md#rate-limits).
 */

const UNIT_MILLISECONDS = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
} as const

export const RATE_LIMIT_PATTERN = /^\s*([1-9]\d*)\s*\/\s*(second|minute|hour|day)\s*$/

/** A number of requests allowed per window, as `@nestjs/throttler` counts them. */
export interface RateLimit {
  limit: number
  ttl: number
}

/** Read a rate limit such as `30/minute`; throw on any other notation. */
export function parseRateLimit(value: string): RateLimit {
  const match = RATE_LIMIT_PATTERN.exec(value)
  if (match === null) {
    throw new Error(`not a rate limit such as '30/minute': '${value}'`)
  }
  const [, limit, unit] = match as unknown as [string, string, keyof typeof UNIT_MILLISECONDS]
  return { limit: Number(limit), ttl: UNIT_MILLISECONDS[unit] }
}
