import { expect, test } from 'vitest'
import { highlightRuns, passageRange } from '../../../src/documents/highlight.ts'

test('a passage counted in code points becomes a range of UTF-16 code units', () => {
  const content = '🙂 Hi. The café opens.'
  const range = passageRange(content, { start: 6, end: 14 })

  expect(content.slice(range.start, range.end)).toBe('The café')
})

test('without a range nothing is highlighted', () => {
  expect(highlightRuns('Text.', 'Text.', 0, null)).toEqual([{ text: 'Text.', highlighted: false }])
})

test('text as written is highlighted exactly, across lines', () => {
  const content = 'The office\nopens. End.'

  expect(highlightRuns(content, content, 0, { start: 4, end: 17 })).toEqual([
    { text: 'The ', highlighted: false },
    { text: 'office\nopens.', highlighted: true },
    { text: ' End.', highlighted: false },
  ])
})

test('parsed text is placed in its source, its offset counted', () => {
  // `> a \*b\*` parsed to `a *b*`, at offset 10 of its Document.
  expect(highlightRuns('a *b*', '> a \\*b\\*', 10, { start: 15, end: 17 })).toEqual([
    { text: 'a ', highlighted: false },
    { text: '*b', highlighted: true },
    { text: '*', highlighted: false },
  ])
})

test('text that cannot be placed is highlighted whole when it overlaps', () => {
  expect(highlightRuns('<b>', '&lt;b&gt;', 10, { start: 12, end: 30 })).toEqual([{ text: '<b>', highlighted: true }])
  expect(highlightRuns('<b>', '&lt;b&gt;', 10, { start: 19, end: 30 })).toEqual([{ text: '<b>', highlighted: false }])
  expect(highlightRuns('<b>', '&lt;b&gt;', 10, { start: 0, end: 10 })).toEqual([{ text: '<b>', highlighted: false }])
})
