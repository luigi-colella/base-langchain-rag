/**
 * FM-38: a file with an HTML block or comment is rejected (docs/architecture.md#supported-markdown).
 * An HTML block made only of a `<script>` element still asks for confirmation (FM-08): it is
 * gone once the script is removed.
 */
import { expect, it } from 'vitest'
import { unsupportedMarkdownMessage } from '../server/fakes/library-app.js'

it.each([
  ['block', '# Page\n\n<div align="center">\nWelcome\n</div>\n', 'HTML block or comment (line 3)'],
  ['comment', '# Page\n\n<!--\n# Draft notes\n-->\n', 'HTML block or comment (line 3)'],
  // Without the script, the blank line left between the tags makes two HTML blocks.
  ['block around a script', '# Page\n\n<div>\n<script>x()</script>\n</div>\n', 'HTML block or comment (lines 3, 5)'],
])('rejects an HTML block: %s', async (_name, content, named) => {
  expect(await unsupportedMarkdownMessage(content)).toContain(named)
})
