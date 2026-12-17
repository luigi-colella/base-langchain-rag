/**
 * FM-49 (accepted limit): a paragraph longer than a Chunk is cut between words. A paragraph
 * written on one line has no line break to cut at, so the cut can fall in the middle of a sentence.
 */
import { expect, it } from 'vitest'
import { CHUNK_SIZE, MarkdownSplitter } from '../../src/server/markdown/splitter.js'

it('cuts a one-line paragraph inside a sentence', async () => {
  const sentence = 'The frobnicator turns every input into a well-formed output. '
  const paragraph = sentence.repeat(Math.floor(CHUNK_SIZE / sentence.length) + 1)
  const chunks = await new MarkdownSplitter().split(`# Notes\n\n${paragraph}\n`)
  expect(chunks).toHaveLength(2)
  const [first, second] = chunks.map((chunk) => chunk.content) as [string, string]
  expect(first.length).toBeLessThanOrEqual(CHUNK_SIZE)
  expect(first.endsWith('.')).toBe(false)
  expect(`${first} ${second}`).toBe(paragraph.trim())
})
