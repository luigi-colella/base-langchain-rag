/**
 * FM-20: a job that keeps failing (a poison job). BullMQ gives up after `INGEST_MAX_ATTEMPTS`
 * attempts and reports the job as finished; the Document becomes `failed`, unless it changed
 * status meanwhile (a Retry).
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { EXHAUSTED_REASON } from '../../src/server/ingestion/failures.js'
import { type LibraryApp, libraryApp, processorOf } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

let library: LibraryApp
let processor: ReturnType<typeof processorOf>

beforeEach(async () => {
  library = await libraryApp()
  processor = processorOf(library.ingestion)
})

afterEach(async () => {
  await library.app.close()
})

it('leaves the Document in ingestion while BullMQ retries the job', async () => {
  const document = insertDocument(library.database, { status: 'processing' })
  await processor.onFailed({ data: { document_id: document.id } } as never, new Error('poison'))
  expect(library.database.rows(DocumentEntity)[0]?.status).toBe('processing')
})

it('fails the Document once the attempts are exhausted', async () => {
  const document = insertDocument(library.database, { status: 'processing' })
  await processor.onFailed({ data: { document_id: document.id }, finishedOn: Date.now() } as never, new Error('poison'))
  expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'failed', failure_reason: EXHAUSTED_REASON })
})

it('does not fail a Document indexed or deleted meanwhile', async () => {
  const document = insertDocument(library.database, { status: 'indexed' })
  await processor.onFailed({ data: { document_id: document.id }, finishedOn: Date.now() } as never, new Error('poison'))
  expect(library.database.rows(DocumentEntity)[0]?.status).toBe('indexed')
})
