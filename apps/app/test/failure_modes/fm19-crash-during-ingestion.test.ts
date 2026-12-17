/**
 * FM-19: the process stops during ingestion. BullMQ runs the stalled job again, and indexing the
 * Document again replaces its Chunks with the same ones: re-indexing is idempotent.
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ChunkEntity } from '../../src/server/database/entities/chunk.entity.js'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('indexes a Document left processing again, with the same Chunks', async () => {
  const document = insertDocument(library.database)
  await library.ingestion.ingest(document.id)
  const chunks = library.database.rows(ChunkEntity).map((chunk) => structuredClone(chunk))
  // The process stopped after indexing, before BullMQ recorded the job as completed: a crash
  // between the start and the finish leaves the Document processing.
  Object.assign(library.database.rows(DocumentEntity)[0] as object, { status: 'processing' })
  await library.ingestion.ingest(document.id)
  expect(chunks).toHaveLength(2)
  expect(library.database.rows(ChunkEntity)).toEqual(chunks)
  expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'indexed', ingest_attempts: 2 })
})
