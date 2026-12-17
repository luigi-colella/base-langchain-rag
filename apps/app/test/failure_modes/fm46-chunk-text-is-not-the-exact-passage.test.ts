/**
 * FM-46 (accepted limit): a Chunk's text is not an exact passage of the Document. The splitter
 * strips every line, drops blank lines and joins the blocks of a section with a hard line break
 * (two spaces and a line break); a hard line break made of trailing spaces is lost. Only
 * whitespace changes, so the document view finds the cited passage by its other characters.
 */
import { expect, it } from 'vitest'
import { locatePassage } from '../../src/server/documents/passages.js'
import { MarkdownSplitter } from '../../src/server/markdown/splitter.js'

const CONTENT = '# Notes\n\n   First paragraph,  \nwith a hard line break.\n\n\n> A quote.\n\n- An item\n'

it('changes the whitespace of the Chunk text', async () => {
  const [chunk] = await new MarkdownSplitter().split(CONTENT)
  expect(chunk?.content).toBe('First paragraph,\nwith a hard line break.  \n> A quote.  \n- An item')
  expect(CONTENT).not.toContain(String(chunk?.content))
})

it('still finds the passage in the Document text', async () => {
  const [chunk] = await new MarkdownSplitter().split(CONTENT)
  const span = locatePassage(CONTENT, String(chunk?.content))
  const passage = CONTENT.slice(span?.start, span?.end)
  expect(passage.startsWith('First paragraph,  \nwith')).toBe(true)
  expect(passage.endsWith('- An item')).toBe(true)
})
