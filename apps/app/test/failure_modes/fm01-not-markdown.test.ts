/** FM-01: a file whose extension is not `.md` or `.markdown` is rejected. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { MAX_FILE_BYTES } from '../../src/server/documents/markdown-file.pipe.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('rejects a text file as not Markdown and keeps nothing', async () => {
  const response = await library.upload('notes.txt', '# Notes\n')
  expect(response.status).toBe(422)
  expect(response.body).toEqual({ code: 'not_markdown', message: 'Not a Markdown file' })
  expect((await library.get('/documents')).body).toEqual([])
  expect(library.queue.added).toEqual([])
})

it('checks the extension before the size', async () => {
  const response = await library.upload('big.txt', Buffer.alloc(MAX_FILE_BYTES + 1, 'a'))
  expect(response.status).toBe(422)
  expect(response.body).toEqual({ code: 'not_markdown', message: 'Not a Markdown file' })
})
