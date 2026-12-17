import { describe, expect, it } from 'vitest'
import { locatePassage } from '../../../src/server/documents/passages.js'
import { MarkdownSplitter } from '../../../src/server/markdown/splitter.js'

const CONTENT = '# Notes\n\n   First paragraph,  \nwith a hard line break.\n\n\n> A quote.\n\n- An item\n'

describe('locatePassage', () => {
  it('finds a Chunk although the splitter changed its whitespace', async () => {
    const [chunk] = await new MarkdownSplitter().split(CONTENT)
    expect(locatePassage(CONTENT, String(chunk?.content))).toEqual({
      start: CONTENT.indexOf('First'),
      end: CONTENT.indexOf('item') + 4,
    })
  })

  it('counts code points', () => {
    const content = '🙂 Smile.\n\nThe café opens.\n'
    const span = locatePassage(content, 'The café\nopens.')
    expect(span).toEqual({ start: 10, end: 25 })
    expect(Array.from(content).slice(10, 25).join('')).toBe('The café opens.')
  })

  it('finds the first occurrence', () => {
    expect(locatePassage('Tea. Tea.', 'Tea.')).toEqual({ start: 0, end: 4 })
  })

  it('does not find a passage missing from the text or without characters', () => {
    expect(locatePassage(CONTENT, 'Another paragraph.')).toBeNull()
    expect(locatePassage(CONTENT, ' \n ')).toBeNull()
  })
})
