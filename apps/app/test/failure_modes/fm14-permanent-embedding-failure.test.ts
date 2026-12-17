/**
 * FM-14: Gemini rejects the content permanently: the job throws `UnrecoverableError`, which BullMQ
 * does not retry, and the Document becomes `failed` with the service's reason.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { UnrecoverableError } from 'bullmq'
import { afterEach, expect, it } from 'vitest'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { type LibraryApp, libraryApp, processorOf } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

let library: LibraryApp | undefined

afterEach(async () => {
  await library?.app.close()
})

it('fails a rejected Document at once', async () => {
  const refused = Object.assign(new Error('Input too long.'), { status: 400 })
  const model = { embedDocuments: () => Promise.reject(refused) } as unknown as Embeddings
  library = await libraryApp({ embeddings: model })
  const document = insertDocument(library.database)
  const error = (await library.ingestion.ingest(document.id).catch((caught: unknown) => caught)) as Error
  expect(error).toBeInstanceOf(UnrecoverableError)
  // BullMQ fails the job without retrying it, and reports it as finished.
  const processor = processorOf(library.ingestion)
  await processor.onFailed({ data: { document_id: document.id }, finishedOn: Date.now() } as never, error)
  expect(library.database.rows(DocumentEntity)[0]).toMatchObject({
    status: 'failed',
    failure_reason: 'The embedding service refused this document: Input too long.',
    ingest_attempts: 1,
  })
})
