/** Recognising an exhausted AI quota (FM-32), for the chat model and the query embedding alike. */

const TOO_MANY_REQUESTS = 429

function isRateLimit(error: object): boolean {
  const { status, lc_error_code: code } = error as { status?: unknown; lc_error_code?: unknown }
  return status === TOO_MANY_REQUESTS || code === 'MODEL_RATE_LIMIT'
}

/**
 * Tell whether `error`, or an error that caused it, is a rate limit of the AI service: LangChain
 * marks it `MODEL_RATE_LIMIT`, and Google's client errors carry the HTTP status 429.
 */
export function isQuotaExhausted(error: unknown): boolean {
  const seen = new Set<unknown>()
  let current = error
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    if (isRateLimit(current)) {
      return true
    }
    seen.add(current)
    current = (current as { cause?: unknown }).cause
  }
  return false
}
