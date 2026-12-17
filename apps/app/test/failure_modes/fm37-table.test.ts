/** FM-37: a file with a table is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it('rejects a table, naming its first line', async () => {
  expect(await unsupportedMarkdownMessage('# Prices\n\n| Plan | Price |\n|------|-------|\n| Free | 0 |\n')).toContain('table (line 3)')
})
