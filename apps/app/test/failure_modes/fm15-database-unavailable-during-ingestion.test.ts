/**
 * FM-15: the database is unavailable during ingestion. The job throws and BullMQ retries it with
 * backoff. If the database is still down after the last attempt, the Document cannot be marked
 * `failed`: it stays in ingestion until it is stuck, and then the user can retry it.
 */
import { UnrecoverableError } from 'bullmq'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { type LibraryApp, libraryApp, processorOf } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

const UNREACHABLE = new Error('connect ECONNREFUSED 127.0.0.1:5432')

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('throws a transient error while attempts remain', async () => {
  const document = insertDocument(library.database)
  library.database.fail({ operation: 'transaction', error: UNREACHABLE })
  const error = await library.ingestion.ingest(document.id).catch((caught: unknown) => caught)
  expect(error).toBe(UNREACHABLE)
  expect(error).not.toBeInstanceOf(UnrecoverableError)
})

it('leaves the Document to be retried once stuck when no attempt remains', async () => {
  const document = insertDocument(library.database, { status: 'processing', status_changed_at: new Date(0) })
  library.database.fail({ operation: 'update', error: UNREACHABLE })
  const processor = processorOf(library.ingestion)
  await processor.onFailed({ data: { document_id: document.id }, finishedOn: Date.now() } as never, UNREACHABLE)
  expect(library.database.rows(DocumentEntity)[0]?.status).toBe('processing')
  library.database.failures.length = 0
  const [listed] = (await library.get('/documents')).body as { retryable: boolean }[]
  expect(listed?.retryable).toBe(true)
})
