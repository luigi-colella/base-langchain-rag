/** FM-47 (accepted limit): the heading path keeps a heading's inline Markdown and closing `#`. */
import { expect, it } from 'vitest'
import { MarkdownSplitter } from '../../src/server/markdown/splitter.js'

it('holds the heading as written in the heading path', async () => {
  const content = '# Using `frob` with **care** ##\n\nText.\n\n## See [the docs](https://example.com)\n\nMore.\n'
  const chunks = await new MarkdownSplitter().split(content)
  expect(chunks.map((chunk) => chunk.headingPath)).toEqual([
    'Using `frob` with **care** ##',
    'Using `frob` with **care** ## › See [the docs](https://example.com)',
  ])
})
