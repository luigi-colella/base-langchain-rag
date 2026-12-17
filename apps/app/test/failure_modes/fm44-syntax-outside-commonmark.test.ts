/** FM-44: syntax outside CommonMark is read as plain text and indexed as written. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { MarkdownSplitter } from '../../src/server/markdown/splitter.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT = '# Notes\n\nEnergy is $E = mc^2$, see the note[^1].\n\n!!! warning\nNot an admonition here.\n\n[^1]: Einstein, 1905.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('accepts the upload', async () => {
  expect((await library.upload('notes.md', CONTENT)).status).toBe(201)
})

it('keeps the syntax as text in the Chunk', async () => {
  const chunks = await new MarkdownSplitter().split(CONTENT)
  expect(chunks.map((chunk) => chunk.content)).toEqual([
    'Energy is $E = mc^2$, see the note[^1].  \n!!! warning\nNot an admonition here.  \n[^1]: Einstein, 1905.',
  ])
})
