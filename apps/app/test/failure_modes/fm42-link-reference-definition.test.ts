/** FM-42: a file with a link reference definition is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it('rejects a link reference definition', async () => {
  const content = '# Links\n\nSee [the docs][docs].\n\n# More\n\n[docs]: https://example.com\n'
  expect(await unsupportedMarkdownMessage(content)).toContain('link reference definition (line 7)')
})
