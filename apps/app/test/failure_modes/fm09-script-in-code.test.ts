/**
 * FM-09: a `<script>` inside inline code is left untouched, without asking. A code block is
 * refused before that, as Markdown that is not supported yet (FM-36).
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

const CONTENT =
  '# Embedding the widget\n\nAdd `<script src="widget.js"></script>` to the page, then call\n`<script>widget.start()</script>`.\n'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

it('stores scripts shown as inline code unchanged', async () => {
  const response = await library.upload('embedding.md', CONTENT)
  expect(response.status).toBe(201)
  const document = await library.get(`/documents/${(response.body as { id: string }).id}`)
  expect((document.body as { content: string }).content).toBe(CONTENT)
})

it('rejects a script in a code block as unsupported Markdown', async () => {
  const response = await library.upload('embedding.md', '# Embedding\n\n```html\n<script>\n</script>\n```\n')
  expect(response.status).toBe(422)
  expect((response.body as { code: string }).code).toBe('unsupported_markdown')
})
