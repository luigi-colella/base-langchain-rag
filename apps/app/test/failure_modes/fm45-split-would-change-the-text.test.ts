/**
 * FM-45: a split that would lose or change text is refused, at upload and at ingestion. No rule
 * foresees every way the splitter can misread Markdown, so the Chunks are compared with the text.
 * Here CommonMark continues a paragraph on an indented line, while the splitter strips that line
 * and reads it as a heading.
 */
import { UnrecoverableError } from 'bullmq'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ChunkEntity } from '../../src/server/database/entities/chunk.entity.js'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'
import { insertDocument } from '../server/fakes/rows.js'

const CONTENT = '# Notes\n\nThe paragraph goes on\n    # on an indented line.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('rejects the upload, naming the line', async () => {
  const response = await library.upload('notes.md', CONTENT)
  expect(response.status).toBe(422)
  expect((response.body as { message: string }).message).toContain('text that the splitter cannot read correctly (line 4)')
})

it('fails a stored Document at ingestion, without retry and without embedding', async () => {
  // Stored before the rule existed, or by a version of the splitter that read it otherwise.
  const document = insertDocument(library.database, { content: CONTENT })
  const error = await library.ingestion.ingest(document.id).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(UnrecoverableError)
  expect((error as Error).message).toBe(
    'This document contains Markdown that is not supported yet: text that the splitter cannot read correctly (line 4). ' +
      'Delete it, change these parts of the file and upload it again.',
  )
  expect(library.database.rows(ChunkEntity)).toEqual([])
})
