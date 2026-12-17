/** FM-39: a file with a heading underlined with `===` or `---` is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it.each(['=====', '-----'])('rejects a heading underlined with %s', async (underline) => {
  expect(await unsupportedMarkdownMessage(`Guide\n${underline}\n\nText.\n`)).toContain('heading underlined with === or --- (line 1)')
})
