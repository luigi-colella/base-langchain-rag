/** FM-02: a file larger than 5 MB is rejected. */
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

it('rejects a file over 5 MB and accepts one of exactly 5 MB', { timeout: 60_000 }, async () => {
  const tooLarge = await library.upload('big.md', Buffer.alloc(MAX_FILE_BYTES + 1, 'a'))
  const atLimit = await library.upload('limit.md', Buffer.alloc(MAX_FILE_BYTES, 'a'))
  expect(tooLarge.status).toBe(413)
  expect(tooLarge.body).toEqual({ code: 'too_large', message: 'File exceeds 5 MB' })
  expect(atLimit.status).toBe(201)
  expect((atLimit.body as { size_bytes: number }).size_bytes).toBe(MAX_FILE_BYTES)
})
