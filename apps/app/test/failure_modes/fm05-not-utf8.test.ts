/** FM-05: a file that is not valid UTF-8 is rejected. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('rejects a Latin-1 file', async () => {
  const response = await library.upload('notes.md', Buffer.from('# Café\n', 'latin1'))
  expect(response.status).toBe(422)
  expect(response.body).toEqual({ code: 'not_utf8', message: 'File is not UTF-8 encoded' })
})

it('accepts a UTF-8 file with a BOM', async () => {
  const response = await library.upload('notes.md', '\uFEFF# Café\n')
  expect(response.status).toBe(201)
  const document = await library.get(`/documents/${(response.body as { id: string }).id}`)
  expect((document.body as { content: string }).content).toBe('# Café\n')
})
