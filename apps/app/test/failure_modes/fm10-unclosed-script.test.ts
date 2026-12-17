/** FM-10: an unclosed `<script>`: the confirmation states how many lines are removed. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT = '# Notes\n\nIntro.\n\n<script>\nvar a = 1;\n\n## Later heading\n\nMore text.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('counts the lines up to the end of the file', async () => {
  const response = await library.upload('notes.md', CONTENT)
  const pending = response.body as { id: string; scripts: unknown[]; message: string }
  const confirmed = await library.post(`/pending-uploads/${pending.id}/confirm`)
  const document = await library.get(`/documents/${(confirmed.body as { id: string }).id}`)
  expect(response.status).toBe(202)
  expect(pending.scripts).toEqual([{ start_line: 5, end_line: 10, closed: false }])
  expect(pending.message).toBe(
    'This file contains 1 <script> element (lines 5-10). It will be removed before upload. ' +
      'The <script> element at line 5 is not closed, so everything up to the end of its block will be removed: lines 5-10 (6 lines). Continue?',
  )
  expect((document.body as { content: string }).content).toBe('# Notes\n\nIntro.\n\n\n')
})
