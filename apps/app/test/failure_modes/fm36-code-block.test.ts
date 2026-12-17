/** FM-36: a file with a fenced or indented code block is rejected (docs/architecture.md#supported-markdown). */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it('rejects a fenced code block with a clear message', async () => {
  expect(await unsupportedMarkdownMessage('# Install\n\nRun:\n\n```bash\n  pip install it\n```\n')).toBe(
    'This file contains Markdown that is not supported yet: fenced code block (line 5). Remove or rewrite these parts and upload the file again.',
  )
})

it.each([
  ['tilde fence', '# Install\n\n~~~\npip install it\n~~~\n', 'fenced code block (line 3)'],
  ['indented', '# Install\n\nRun:\n\n    pip install it\n', 'indented code block (line 5)'],
])('rejects every kind of code block: %s', async (_name, content, named) => {
  expect(await unsupportedMarkdownMessage(content)).toContain(named)
})
