import { describe, expect, it } from 'vitest'
import { MarkdownSplitter } from '../../../src/server/markdown/splitter.js'
import { FENCED_CODE_BLOCK, UNREADABLE_TEXT, UnsupportedMarkdownError } from '../../../src/server/markdown/support.js'

async function split(text: string, chunkSize = 1500): Promise<[string, string][]> {
  const chunks = await new MarkdownSplitter(chunkSize).split(text)
  return chunks.map((chunk) => [chunk.headingPath, chunk.content])
}

async function refusal(text: string): Promise<unknown> {
  const error = await new MarkdownSplitter().split(text).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(UnsupportedMarkdownError)
  return (error as UnsupportedMarkdownError).elements
}

describe('MarkdownSplitter', () => {
  it('makes each section a Chunk with its heading path', async () => {
    const text = [
      'Before any heading.',
      '',
      '# Guide',
      '',
      'Intro.',
      '',
      '## Install',
      '',
      'Run the installer.',
      '',
      '### Linux',
      '',
      'Use the package.',
      '',
      '## Use',
      '',
      'Start it.',
      '',
    ].join('\n')
    expect(await split(text)).toEqual([
      ['', 'Before any heading.'],
      ['Guide', 'Intro.'],
      ['Guide › Install', 'Run the installer.'],
      ['Guide › Install › Linux', 'Use the package.'],
      ['Guide › Use', 'Start it.'],
    ])
  })

  it('makes no Chunk of a heading without text of its own', async () => {
    expect(await split('# Guide\n\n## Install\n\nRun it.\n')).toEqual([['Guide › Install', 'Run it.']])
  })

  it('keeps an empty heading in the heading path', async () => {
    expect(await split('#\n\nText.\n')).toEqual([['', 'Text.']])
  })

  it('cuts a long section into Chunks of the size limit', async () => {
    const chunks = await split(`# Notes\n\n${'word '.repeat(50)}\n`, 60)
    expect(chunks.every(([, content]) => content.length <= 60)).toBe(true)
    expect(chunks.map(([, content]) => content).join(' ')).toBe('word '.repeat(50).trim())
    expect(new Set(chunks.map(([path]) => path))).toEqual(new Set(['Notes']))
  })

  it('makes no Chunk of an empty text', async () => {
    expect(await split('')).toEqual([])
  })

  it('refuses unsupported Markdown before splitting', async () => {
    expect(await refusal('# Code\n\n```python\nx = 1\n```\n')).toEqual([{ name: FENCED_CODE_BLOCK, line: 3 }])
  })

  it('refuses a line read as a heading by mistake', async () => {
    // CommonMark continues the paragraph; the splitter strips the line and sees a heading.
    expect(await refusal('A paragraph\n    # that goes on.\n')).toEqual([{ name: UNREADABLE_TEXT, line: 2 }])
  })

  it('refuses a heading missed at the end at the last line with text', async () => {
    // The splitter takes the first line for a code fence, so it misses the heading after it.
    expect(await refusal('``` not a fence `` here\n\n# Title\n\n')).toEqual([{ name: UNREADABLE_TEXT, line: 3 }])
  })

  it('refuses a heading missed before more text where the text differs', async () => {
    expect(await refusal('``` not a fence `` here\n\n# Title\n\nMore text.\n')).toEqual([{ name: UNREADABLE_TEXT, line: 5 }])
  })

  it('reads a tilde fence opened by mistake until its closing line', async () => {
    // An indented `~~~` continues the paragraph for CommonMark; the splitter opens a code block.
    expect(await refusal('Text\n    ~~~\n# Kept\nmore\n    ~~~\n')).toEqual([{ name: UNREADABLE_TEXT, line: 4 }])
  })
})
