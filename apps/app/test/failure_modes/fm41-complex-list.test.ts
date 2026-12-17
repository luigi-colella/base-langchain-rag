/** FM-41: a file with a nested list or a list item of several blocks is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it('rejects a nested list', async () => {
  expect(await unsupportedMarkdownMessage('# Steps\n\n- Install\n  - on Linux\n  - on macOS\n- Run\n')).toContain('nested list (line 4)')
})

it('rejects a list item with two paragraphs', async () => {
  expect(await unsupportedMarkdownMessage('# Steps\n\n- Install\n\n  Then restart.\n- Run\n')).toContain(
    'list item with more than one paragraph or block (line 3)',
  )
})
