/**
 * FM-30: when a step of a Document's deletion fails, the whole deletion is rolled back. Here the
 * last step, deleting the `documents` row, fails after the Citations were cleared and the Chunks
 * deleted.
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { QueryFailedError } from 'typeorm'
import { ChunkEntity } from '../../src/server/database/entities/chunk.entity.js'
import { CitationEntity } from '../../src/server/database/entities/citation.entity.js'
import { DocumentEntity } from '../../src/server/database/entities/document.entity.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'
import { insertChunk, insertCitation, insertDocument } from '../server/fakes/rows.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('leaves the Document, its Chunks and its Citations intact', async () => {
  const document = insertDocument(library.database, { status: 'indexed' })
  insertChunk(library.database, document.id)
  const citation = insertCitation(library.database, document.id)
  library.database.fail({
    operation: 'delete',
    entity: DocumentEntity,
    error: new QueryFailedError('DELETE', [], new Error('deletion refused for the test')),
  })
  const response = await library.delete(`/documents/${document.id}`)
  expect(response.status).toBe(503)
  expect(response.body).toEqual({
    code: 'database_error',
    message: 'The request could not be completed and nothing was changed. Please try again.',
  })
  library.database.failures.length = 0
  const kept = await library.get(`/documents/${document.id}`)
  expect(kept.status).toBe(200)
  expect((kept.body as { citing_answers: number }).citing_answers).toBe(1)
  expect(library.database.rows(CitationEntity)).toEqual([citation])
  expect(library.database.rows(ChunkEntity)).toHaveLength(1)
})

it('clears the excerpts of the Citations when the deletion succeeds', async () => {
  const document = insertDocument(library.database, { status: 'indexed' })
  insertChunk(library.database, document.id)
  insertCitation(library.database, document.id)
  await library.delete(`/documents/${document.id}`).expect(204)
  expect(library.database.rows(DocumentEntity)).toEqual([])
  expect(library.database.rows(ChunkEntity)).toEqual([])
  expect(library.database.rows(CitationEntity)[0]).toMatchObject({ document_id: null, excerpt: null, heading_path: null })
  expect(library.database.rows(CitationEntity)[0]?.document_deleted_at).toBeInstanceOf(Date)
})
