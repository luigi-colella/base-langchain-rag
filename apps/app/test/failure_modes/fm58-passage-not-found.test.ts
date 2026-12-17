/**
 * FM-58: the cited passage cannot be found in its Document: the Chunk is not the Document's, or
 * its text is no longer in the Document (`passage_not_found`, 404).
 */
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'
import { insertChunk, insertDocument } from '../server/fakes/rows.js'

const NOT_FOUND = { code: 'passage_not_found', message: 'The cited passage could not be found in this document.' }

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('locates a Chunk of the Document', async () => {
  const document = insertDocument(library.database)
  const chunk = insertChunk(library.database, document.id, 'First\npart.')
  const response = await library.get(`/documents/${document.id}/passages/${chunk.id}`)
  expect(response.status).toBe(200)
  expect(response.body).toEqual({ chunk_id: chunk.id, heading_path: 'Guide', start: 9, end: 20 })
})

it('refuses a Chunk of another Document', async () => {
  const document = insertDocument(library.database)
  const other = insertDocument(library.database, { content: '# Other\n\nFirst part.' })
  const chunk = insertChunk(library.database, other.id)
  const response = await library.get(`/documents/${document.id}/passages/${chunk.id}`)
  expect(response.status).toBe(404)
  expect(response.body).toEqual(NOT_FOUND)
})

it('refuses a Chunk whose text is no longer in the Document', async () => {
  const document = insertDocument(library.database)
  const chunk = insertChunk(library.database, document.id, 'Text that was replaced.')
  expect((await library.get(`/documents/${document.id}/passages/${chunk.id}`)).body).toEqual(NOT_FOUND)
})

it('refuses a passage of a Document that does not exist', async () => {
  const response = await library.get(`/documents/${randomUUID()}/passages/${randomUUID()}`)
  expect(response.status).toBe(404)
  expect((response.body as { code: string }).code).toBe('document_not_found')
})
