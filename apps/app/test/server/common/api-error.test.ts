import { describe, expect, it } from 'vitest'
import { ApiError, Refusal, uploadRejected } from '../../../src/server/common/api-error.js'

function contract(error: ApiError) {
  return [error.getStatus(), error.code, error.message]
}

const document = { id: 'a1', title: 'Guide', uploaded_at: new Date('2026-12-01T23:30:00Z') }

describe('refusals', () => {
  it.each([
    [Refusal.duplicate(document), 409, 'duplicate', 'Same content as Guide, uploaded on 2026-12-01'],
    [Refusal.nameConflict('guide.md', document), 409, 'name_conflict', 'A document named guide.md already exists. Replace it?'],
    [Refusal.documentNotFound(), 404, 'document_not_found', 'This document does not exist. It may have been deleted.'],
    [Refusal.passageNotFound(), 404, 'passage_not_found', 'The cited passage could not be found in this document.'],
    [Refusal.pendingUploadNotFound(), 404, 'pending_upload_not_found', 'This upload no longer exists, please upload again'],
    [Refusal.pendingUploadExpired(), 410, 'pending_upload_expired', 'Upload expired, please upload again'],
    [Refusal.notRetryable(), 409, 'not_retryable', 'Only failed documents, or documents stuck in ingestion, can be retried'],
    [Refusal.ingestNotQueued(), 503, 'ingest_not_queued', 'The document could not be queued for indexing, please try again'],
    [Refusal.conversationNotFound(), 404, 'conversation_not_found', 'This conversation does not exist. It may have been deleted.'],
    [Refusal.conversationDeleted(), 404, 'conversation_deleted', 'This conversation was deleted.'],
    [Refusal.invalidArgument('Write a question first.'), 422, 'invalid_argument', 'Write a question first.'],
    [Refusal.questionInDeletedConversation(), 422, 'invalid_argument', 'This conversation was deleted.'],
    [
      Refusal.answerInProgress(),
      409,
      'answer_in_progress',
      'A question is already being answered in this conversation. Wait for its answer, then ask again.',
    ],
    [Refusal.aiQuotaExhausted(), 503, 'ai_quota_exhausted', 'The AI service quota is exhausted, try again later'],
    [
      Refusal.databaseError(),
      503,
      'database_error',
      'The request could not be completed and nothing was changed. Please try again.',
    ],
  ])('%#: %s', (error, status, code, message) => {
    expect(contract(error)).toEqual([status, code, message])
  })

  it('keeps the other Document in the body of a conflict', () => {
    expect(Refusal.nameConflict('guide.md', document).body()).toEqual({
      code: 'name_conflict',
      message: 'A document named guide.md already exists. Replace it?',
      document,
    })
  })
})

describe('upload rejections', () => {
  it.each([
    ['NOT_MARKDOWN', 422, 'not_markdown', 'Not a Markdown file'],
    ['TOO_LARGE', 413, 'too_large', 'File exceeds 5 MB'],
    ['EMPTY', 422, 'empty', 'File is empty'],
    ['BINARY', 422, 'binary', 'File contains binary data'],
    ['NOT_UTF8', 422, 'not_utf8', 'File is not UTF-8 encoded'],
    ['UNSUPPORTED_MARKDOWN', 422, 'unsupported_markdown', 'File contains Markdown that is not supported yet'],
  ] as const)('%s', (rejection, status, code, message) => {
    expect(contract(uploadRejected(rejection))).toEqual([status, code, message])
  })

  it('carries the details the user needs, such as lines', () => {
    const message = 'This file contains Markdown that is not supported yet: table (line 3).'
    expect(contract(uploadRejected('UNSUPPORTED_MARKDOWN', message))).toEqual([422, 'unsupported_markdown', message])
  })
})
