/**
 * Refusals: every one is an HTTP status, a `code` and a message written for the user. The codes
 * and messages are part of the API contract: the client shows the messages as they are.
 */
import { HttpException, HttpStatus } from '@nestjs/common'
import type { ErrorBody, ExistingDocument } from './error-body.dto.js'

export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly document: ExistingDocument | null = null,
    /** Seconds after which the client may try again (`Retry-After`). */
    readonly retryAfter: number | null = null,
  ) {
    super(message, status)
  }

  body(): ErrorBody {
    const body: ErrorBody = { code: this.code, message: this.message }
    if (this.document !== null) {
      body.document = this.document
    }
    return body
  }
}

/** The file breaks a validation rule (docs/architecture.md#validation), in the order they are checked. */
export const UploadRejection = {
  NOT_MARKDOWN: 'Not a Markdown file',
  TOO_LARGE: 'File exceeds 5 MB',
  EMPTY: 'File is empty',
  BINARY: 'File contains binary data',
  NOT_UTF8: 'File is not UTF-8 encoded',
  UNSUPPORTED_MARKDOWN: 'File contains Markdown that is not supported yet',
} as const

export type UploadRejectionName = keyof typeof UploadRejection

/** Refuse an upload; `message` replaces the rule's message when the user needs details, such as lines. */
export function uploadRejected(rejection: UploadRejectionName, message?: string): ApiError {
  const status = rejection === 'TOO_LARGE' ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.UNPROCESSABLE_ENTITY
  return new ApiError(status, rejection.toLowerCase(), message ?? UploadRejection[rejection])
}

function isoDate(moment: Date): string {
  return moment.toISOString().slice(0, 10)
}

/** Every refusal of the API but upload rejections, by name. */
export const Refusal = {
  duplicate: (document: ExistingDocument) =>
    new ApiError(
      HttpStatus.CONFLICT,
      'duplicate',
      `Same content as ${document.title}, uploaded on ${isoDate(document.uploaded_at)}`,
      document,
    ),
  nameConflict: (fileName: string, document: ExistingDocument) =>
    new ApiError(
      HttpStatus.CONFLICT,
      'name_conflict',
      `A document named ${fileName} already exists. Replace it?`,
      document,
    ),
  documentNotFound: () =>
    new ApiError(
      HttpStatus.NOT_FOUND,
      'document_not_found',
      'This document does not exist. It may have been deleted.',
    ),
  passageNotFound: () =>
    new ApiError(
      HttpStatus.NOT_FOUND,
      'passage_not_found',
      'The cited passage could not be found in this document.',
    ),
  pendingUploadNotFound: () =>
    new ApiError(
      HttpStatus.NOT_FOUND,
      'pending_upload_not_found',
      'This upload no longer exists, please upload again',
    ),
  pendingUploadExpired: () =>
    new ApiError(HttpStatus.GONE, 'pending_upload_expired', 'Upload expired, please upload again'),
  notRetryable: () =>
    new ApiError(
      HttpStatus.CONFLICT,
      'not_retryable',
      'Only failed documents, or documents stuck in ingestion, can be retried',
    ),
  ingestNotQueued: () =>
    new ApiError(
      HttpStatus.SERVICE_UNAVAILABLE,
      'ingest_not_queued',
      'The document could not be queued for indexing, please try again',
    ),
  conversationNotFound: () =>
    new ApiError(
      HttpStatus.NOT_FOUND,
      'conversation_not_found',
      'This conversation does not exist. It may have been deleted.',
    ),
  conversationDeleted: () =>
    new ApiError(HttpStatus.NOT_FOUND, 'conversation_deleted', 'This conversation was deleted.'),
  /** A request whose content is refused, such as an empty Question (FM-53). */
  invalidArgument: (message: string) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid_argument', message),
  /** A Question asked in a deleted Conversation (FM-63). */
  questionInDeletedConversation: () =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid_argument', 'This conversation was deleted.'),
  /** FM-55. */
  answerInProgress: () =>
    new ApiError(
      HttpStatus.CONFLICT,
      'answer_in_progress',
      'A question is already being answered in this conversation. Wait for its answer, then ask again.',
    ),
  /** FM-32. */
  aiQuotaExhausted: () =>
    new ApiError(
      HttpStatus.SERVICE_UNAVAILABLE,
      'ai_quota_exhausted',
      'The AI service quota is exhausted, try again later',
    ),
  /** FM-31. */
  rateLimited: (retryAfter: number) =>
    new ApiError(
      HttpStatus.TOO_MANY_REQUESTS,
      'rate_limited',
      `Too many requests. Please wait ${retryAfter === 1 ? '1 second' : `${String(retryAfter)} seconds`} and try again.`,
      null,
      retryAfter,
    ),
  databaseError: () =>
    new ApiError(
      HttpStatus.SERVICE_UNAVAILABLE,
      'database_error',
      'The request could not be completed and nothing was changed. Please try again.',
    ),
} as const
