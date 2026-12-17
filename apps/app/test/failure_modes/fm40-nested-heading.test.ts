/** FM-40: a file with a heading inside a block quote or a list is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it.each([
  ['block quote', '# Guide\n\n> # Quoted heading\n> Text.\n'],
  ['list', '# Guide\n\n- # Listed heading\n'],
])('rejects a heading inside a container: %s', async (_name, content) => {
  expect(await unsupportedMarkdownMessage(content)).toContain('heading inside a block quote or list (line 3)')
})
