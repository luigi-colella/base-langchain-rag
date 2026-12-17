/** FM-12: invalid YAML front matter is treated as text and the upload proceeds. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { type LibraryApp, libraryApp } from '../server/fakes/library-app.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

async function stored(fileName: string, content: string): Promise<Record<string, unknown>> {
  const response = await library.upload(fileName, content)
  expect(response.status).toBe(201)
  return (await library.get(`/documents/${(response.body as { id: string }).id}`)).body as Record<string, unknown>
}

it('keeps invalid front matter in the indexed text', async () => {
  const content = '---\ntitle: [never closed\n\n---\n# Body\n'
  expect(await stored('broken.md', content)).toMatchObject({ title: 'broken.md', front_matter: null, content })
})

it('rejects invalid front matter read as an underlined heading', async () => {
  // As text, the closing `---` right under a line underlines it as a heading (FM-39).
  const response = await library.upload('broken.md', '---\ntitle: [never closed\n---\n# Body\n')
  expect(response.status).toBe(422)
  expect((response.body as { code: string }).code).toBe('unsupported_markdown')
  expect((response.body as { message: string }).message).toContain('heading underlined with === or --- (line 2)')
})

it('keeps valid front matter apart and names the Document after it', async () => {
  expect(await stored('guide.md', '---\ntitle: The Guide\n---\n# Body\n')).toMatchObject({
    title: 'The Guide',
    front_matter: { title: 'The Guide' },
    content: '# Body\n',
  })
})
