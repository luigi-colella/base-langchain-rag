/** FM-04: a file containing NUL bytes is rejected as binary data. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

let library: LibraryApp

beforeAll(async () => {
  library = await libraryApp()
})

afterAll(async () => {
  await library.app.close()
})

it('rejects a file with NUL bytes', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])
  const response = await library.upload('image.md', png)
  expect(response.status).toBe(422)
  expect(response.body).toEqual({ code: 'binary', message: 'File contains binary data' })
})
