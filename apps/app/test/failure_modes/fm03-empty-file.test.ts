/** FM-03: an empty file, or one with only a BOM and whitespace, is rejected. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

let library: LibraryApp

beforeAll(async () => {
  library = await libraryApp()
})

afterAll(async () => {
  await library.app.close()
})

it.each([
  Buffer.from(''),
  Buffer.from(' \r\n\t\n'),
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from([0xef, 0xbb, 0xbf, 0x20, 0x20, 0x0a]),
])('rejects an empty file: %j', async (content) => {
  const response = await library.upload('empty.md', content)
  expect(response.status).toBe(422)
  expect(response.body).toEqual({ code: 'empty', message: 'File is empty' })
})
