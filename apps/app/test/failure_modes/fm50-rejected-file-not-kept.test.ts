/**
 * FM-50 (accepted limit): a file rejected for unsupported Markdown is not kept. Once that Markdown
 * is supported, the user has to upload the file again: the Library holds no copy to process
 * again. A Replace with such a file keeps the Document it would replace.
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp, unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

const UNSUPPORTED = '# Guide\n\n| a | b |\n|---|---|\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('stores nothing', async () => {
  // `unsupportedMarkdownMessage` checks that nothing is kept.
  expect(await unsupportedMarkdownMessage(UNSUPPORTED)).toContain('table (line 3)')
})

it('keeps the Document that a Replace with an unsupported file would replace', async () => {
  const original = (await library.upload('guide.md', '# Guide\n\nText.\n')).body as { id: string }
  const response = await library.replace(original.id, 'guide.md', UNSUPPORTED)
  expect(response.status).toBe(422)
  expect((response.body as { code: string }).code).toBe('unsupported_markdown')
  const document = await library.get(`/documents/${original.id}`)
  expect((document.body as { content: string }).content).toBe('# Guide\n\nText.\n')
})
