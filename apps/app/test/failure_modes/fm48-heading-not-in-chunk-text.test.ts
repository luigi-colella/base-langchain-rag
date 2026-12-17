/**
 * FM-48 (accepted limit): a heading is in the Chunk's heading path, not in its text. The text is
 * what gets embedded, so the embedding does not see the headings above the Chunk.
 */
import { expect, it } from 'vitest'
import { MarkdownSplitter } from '../../src/server/markdown/splitter.js'

it('keeps the heading only in the heading path', async () => {
  expect(await new MarkdownSplitter().split('# Frobnicator setup\n\nRun the installer.\n')).toEqual([
    { content: 'Run the installer.', headingPath: 'Frobnicator setup' },
  ])
})
