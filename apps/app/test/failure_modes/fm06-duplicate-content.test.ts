/**
 * FM-06: an upload with the same content as an existing Document is rejected. Content counts as
 * the same through BOM, CRLF line endings, trailing blanks and the Unicode normalization form,
 * whatever the file name (docs/architecture.md#duplicates).
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const ORIGINAL = '---\ntitle: Café guide\n---\n# Café\n\nOpening hours.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it.each([
  ['same bytes', ORIGINAL],
  ['bom', `\uFEFF${ORIGINAL}`],
  ['crlf', ORIGINAL.replaceAll('\n', '\r\n')],
  ['trailing blanks', ORIGINAL.replace('hours.', 'hours.   ')],
  ['nfd', ORIGINAL.replaceAll('é', 'é')],
])('rejects the same content, naming the existing Document: %s', async (_name, variant) => {
  const original = (await library.upload('guide.md', ORIGINAL)).body as { id: string; created_at: string }
  const response = await library.upload('copy.md', variant)
  expect(response.status).toBe(409)
  expect(response.body).toEqual({
    code: 'duplicate',
    message: `Same content as Café guide, uploaded on ${original.created_at.slice(0, 10)}`,
    document: { id: original.id, title: 'Café guide', uploaded_at: original.created_at },
  })
  expect(((await library.get('/documents')).body as { id: string }[]).map((document) => document.id)).toEqual([original.id])
  expect(library.queue.added).toHaveLength(1)
})

it('frees the content of a deleted Document', async () => {
  const original = (await library.upload('guide.md', ORIGINAL)).body as { id: string }
  await library.delete(`/documents/${original.id}`).expect(204)
  expect((await library.upload('guide.md', ORIGINAL)).status).toBe(201)
})
