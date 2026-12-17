/**
 * FM-13: Gemini answers 429 or times out during ingestion. The job throws, so BullMQ retries it
 * with backoff (`ingestBackoff`) up to `INGEST_MAX_ATTEMPTS` attempts; once the last attempt
 * failed, the Document becomes `failed` with a reason the user can act on.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { UnrecoverableError } from 'bullmq'
import { afterEach, expect, it, vi } from 'vitest'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { EXHAUSTED_REASON } from '../../src/server/ingestion/failures.js'
import { ingestBackoff } from '../../src/server/ingestion/ingest-queue.js'
import { type LibraryApp, libraryApp, processorOf } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

let library: LibraryApp | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await library?.app.close()
})

const RATE_LIMITED = Object.assign(new Error('[429 Too Many Requests] quota'), { status: 429 })

function embeddings(embed: () => Promise<number[][]>): Embeddings {
  return { embedDocuments: embed, embedQuery: () => Promise.resolve([]) } as unknown as Embeddings
}

it.each([
  ['rate limit', embeddings(() => Promise.reject(new Error('Error embedding content', { cause: RATE_LIMITED }))), 300],
  ['timeout', embeddings(() => new Promise(() => undefined)), 0.05],
])('throws a transient error for BullMQ to retry: %s', async (_name, model, timeout) => {
  library = await libraryApp({ embeddings: model, settings: { INGEST_TIMEOUT_SECONDS: timeout } })
  const document = insertDocument(library.database)
  const error = await library.ingestion.ingest(document.id).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(Error)
  expect(error).not.toBeInstanceOf(UnrecoverableError)
  expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'processing', failure_reason: null, ingest_attempts: 1 })
})

it('retries with an exponential backoff with jitter, capped at 10 minutes', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  expect([1, 2, 3, 10].map(ingestBackoff)).toEqual([5_000, 10_000, 20_000, 300_000])
  vi.spyOn(Math, 'random').mockReturnValue(0.999999)
  expect(ingestBackoff(10)).toBe(600_000)
})

it('fails the Document after the last attempt', async () => {
  library = await libraryApp()
  const document = insertDocument(library.database, { status: 'processing', ingest_attempts: 5 })
  const processor = processorOf(library.ingestion)
  const job = { data: { document_id: document.id }, finishedOn: Date.now() }
  await processor.onFailed(job as never, new Error('[429 Too Many Requests] quota'))
  expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'failed', failure_reason: EXHAUSTED_REASON })
})
