/**
 * Which ingestion failures are worth retrying, and what the user reads when one is final.
 *
 * A failure is permanent when retrying cannot change it: the text holds Markdown that the
 * splitter does not handle (docs/architecture.md#supported-markdown), or the embedding service
 * refused the request with a client error other than a timeout (408) or a rate limit (429).
 * Every other failure (rate limits, server errors, timeouts, an unreachable database, an
 * unexpected error) is transient, and BullMQ retries it with backoff a bounded number of times.
 */
import { describe, UnsupportedMarkdownError } from '../markdown/support.js'

const RETRYABLE_CLIENT_ERRORS = new Set([408, 429])

export const MAX_MESSAGE_LENGTH = 300

/** The Document's failure reason when its text cannot be split. */
export function unsupportedReason(error: UnsupportedMarkdownError): string {
  return `This document contains Markdown that is not supported yet: ${describe(error.elements)}. Delete it, change these parts of the file and upload it again.`
}

/** The Document's failure reason after a permanent failure, with the service's explanation. */
export function rejectedReason(message: string): string {
  return `The embedding service refused this document: ${message.slice(0, MAX_MESSAGE_LENGTH)}`
}

/** The Document's failure reason once the transient failures used up every attempt. */
export const EXHAUSTED_REASON = 'The document could not be indexed after several attempts. Use Retry to try again later.'

/** The Document's failure reason when its ingest job could not be queued (FM-16). */
export const NOT_QUEUED_REASON = 'The document could not be queued for indexing. Use Retry to try again.'

/** The failure reason when retrying cannot help, `null` for a transient failure. */
export function permanentFailureReason(error: unknown): string | null {
  let cause = error
  while (cause instanceof Error) {
    if (cause instanceof UnsupportedMarkdownError) {
      return unsupportedReason(cause)
    }
    const { status } = cause as { status?: unknown }
    if (typeof status === 'number') {
      const clientError = status >= 400 && status < 500
      return clientError && !RETRYABLE_CLIENT_ERRORS.has(status) ? rejectedReason(cause.message) : null
    }
    cause = cause.cause
  }
  return null
}
