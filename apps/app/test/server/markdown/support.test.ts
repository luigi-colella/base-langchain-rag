import { describe as group, expect, it } from 'vitest'
import {
  blockName,
  COMPLEX_LIST_ITEM,
  describe,
  FENCED_CODE_BLOCK,
  findUnsupported,
  HTML_BLOCK,
  INDENTED_CODE_BLOCK,
  LINK_REFERENCE_DEFINITION,
  NESTED_HEADING,
  NESTED_LIST,
  TABLE,
  UNDERLINED_HEADING,
  UnsupportedMarkdownError,
} from '../../../src/server/markdown/support.js'

function found(text: string): [string, number][] {
  return findUnsupported(text).map((element) => [element.name, element.line])
}

group('supported Markdown (docs/architecture.md#supported-markdown)', () => {
  it('supports plain text Markdown', () => {
    const text = [
      'Before any heading, with *emphasis*, **strong**, `code`, a [link](https://example.com),',
      'an ![image](picture.png), <kbd>inline HTML</kbd> and a hard\\',
      'line break.',
      '',
      '# Heading ##',
      '',
      '> A quote',
      '> > nested in a quote, with a list:',
      '> - one',
      '',
      '1. first item',
      '   that goes on',
      '2. second item',
      '',
      '- loose item',
      '',
      '-',
      '',
      '---',
      '',
      'Footnote[^1], $$math$$ and !!! admonition are plain text.',
      '',
      '[^1]: The footnote.',
      '',
    ].join('\n')
    expect(found(text)).toEqual([])
  })

  it.each<[string, [string, number][]]>([
    ['Intro.\n\n```python\nx = 1\n```\n', [[FENCED_CODE_BLOCK, 3]]],
    ['~~~\ncode\n~~~\n', [[FENCED_CODE_BLOCK, 1]]],
    ['Intro.\n\n    x = 1\n', [[INDENTED_CODE_BLOCK, 3]]],
    ['| a | b |\n|---|---|\n| 1 | 2 |\n', [[TABLE, 1]]],
    ['<div>\ntext\n</div>\n', [[HTML_BLOCK, 1]]],
    ['Intro.\n\n<!-- a comment -->\n', [[HTML_BLOCK, 3]]],
    ['Title\n=====\n', [[UNDERLINED_HEADING, 1]]],
    ['Title\n-----\n', [[UNDERLINED_HEADING, 1]]],
    ['> # Quoted heading\n', [[NESTED_HEADING, 1]]],
    ['- # Listed heading\n', [[NESTED_HEADING, 1]]],
    ['- one\n  - two\n', [[NESTED_LIST, 2]]],
    ['> - one\n>   1. two\n', [[NESTED_LIST, 2]]],
    ['- one\n\n  more about one\n', [[COMPLEX_LIST_ITEM, 1]]],
    ['- one\n  > a quote\n', [[COMPLEX_LIST_ITEM, 1]]],
    [
      '- one\n\n  more\n  - two\n',
      [
        [COMPLEX_LIST_ITEM, 1],
        [NESTED_LIST, 4],
      ],
    ],
    ['See [the docs][docs].\n\n[docs]: https://example.com\n', [[LINK_REFERENCE_DEFINITION, 3]]],
    ['[docs]: https://example.com\n[docs]: https://example.org\n', [[LINK_REFERENCE_DEFINITION, 1]]],
  ])('finds each unsupported element at its first line: %j', (text, expected) => {
    expect(found(text)).toEqual(expected)
  })

  it.each([
    ['\t', 'tab character U+0009'],
    [' ', 'no-break space character U+00A0'],
    ['　', 'ideographic space character U+3000'],
    ['‍', 'zero width joiner character U+200D'],
    ['‌', 'zero width non-joiner character U+200C'],
    ['­', 'soft hyphen character U+00AD'],
    ['\u0007', 'control character U+0007'],
  ])('finds a character the splitter removes once per line: %j', (character, name) => {
    expect(found(`Fine.\n\nOne${character}two${character}three.\n`)).toEqual([[name, 3]])
  })

  it('lists the elements by line', () => {
    expect(found('Title\n=====\n\n| a |\n|---|\n\n```\ncode\n```\n\nTab\there.\n')).toEqual([
      [UNDERLINED_HEADING, 1],
      [TABLE, 4],
      [FENCED_CODE_BLOCK, 7],
      ['tab character U+0009', 11],
    ])
  })

  it('names any other block by its type', () => {
    // The parser has no other block today: a plugin or a new version could add one.
    expect(blockName('math_block')).toBe('Markdown element `math_block`')
    expect(blockName('table')).toBe(TABLE)
  })

  it('names each kind once with its lines', () => {
    const elements = [
      { name: TABLE, line: 3 },
      { name: FENCED_CODE_BLOCK, line: 5 },
      { name: TABLE, line: 9 },
      { name: TABLE, line: 9 },
    ]
    expect(describe(elements)).toBe('table (lines 3, 9), fenced code block (line 5)')
  })

  it('counts the lines past the first five', () => {
    const elements = Array.from({ length: 8 }, (_, index) => ({ name: TABLE, line: index + 1 }))
    expect(describe(elements)).toBe('table (lines 1, 2, 3, 4, 5 and 3 more)')
  })

  it('describes its elements in the error', () => {
    const error = new UnsupportedMarkdownError([{ name: TABLE, line: 2 }])
    expect(error.message).toBe('table (line 2)')
    expect(error.elements).toEqual([{ name: TABLE, line: 2 }])
  })
})
