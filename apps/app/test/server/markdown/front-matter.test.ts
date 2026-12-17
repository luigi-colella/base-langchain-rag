import { describe, expect, it } from 'vitest'
import { displayTitle, splitFrontMatter } from '../../../src/server/markdown/front-matter.js'

describe('front matter (docs/architecture.md#front-matter)', () => {
  it('parses a valid block and removes it from the body', () => {
    const split = splitFrontMatter('---\ntitle: Release notes\ntags: [a, b]\n---\n# Notes\n')
    expect(split).toEqual({ data: { title: 'Release notes', tags: ['a', 'b'] }, body: '# Notes\n' })
    expect(displayTitle(split, 'notes.md')).toBe('Release notes')
  })

  it.each(['tags: [a]', 'title: 42', "title: '   '", 'title:', ''])(
    'names the Document after the file without a string title: %j',
    (frontMatter) => {
      const split = splitFrontMatter(`---\n${frontMatter}\n---\nBody\n`)
      expect(split.data).not.toBeNull()
      expect(split.body).toBe('Body\n')
      expect(displayTitle(split, 'notes.md')).toBe('notes.md')
    },
  )

  it('strips the title', () => {
    expect(displayTitle(splitFrontMatter("---\ntitle: '  Spaced  '\n---\n"), 'a.md')).toBe('Spaced')
  })

  it('reads an empty block, or one with only comments or null, as an empty mapping', () => {
    expect(splitFrontMatter('---\n---\nBody').data).toEqual({})
    expect(splitFrontMatter('---\n# just a comment\n---\nBody').data).toEqual({})
    expect(splitFrontMatter('---\n~\n---\nBody').data).toEqual({})
  })

  it.each([
    '---\ntitle: [unclosed\n---\nBody\n',
    '---\n- a list\n- not a mapping\n---\nBody\n',
    '---\njust a string\n---\nBody\n',
    '---\nbase: &anchor {a: 1}\ncopy: *anchor\n---\nBody\n',
    '---\n? [a, b]\n: complex key\n---\nBody\n',
    '---\ntitle: never closed\n\nBody\n',
    'Intro\n---\ntitle: not at the start\n---\n',
    '\n---\ntitle: after a blank line\n---\n',
    '--- \ntitle: x\n--\n',
  ])('keeps anything but a valid mapping at the very start in the body: %j', (text) => {
    const split = splitFrontMatter(text)
    expect(split).toEqual({ data: null, body: text })
    expect(displayTitle(split, 'notes.md')).toBe('notes.md')
  })

  it('accepts delimiters with trailing blanks', () => {
    expect(splitFrontMatter('---  \ntitle: T\n--- \nBody').data).toEqual({ title: 'T' })
  })

  it('accepts duplicate keys, the last one winning, as YAML 1.1 readers do', () => {
    expect(splitFrontMatter('---\ntitle: A\ntitle: B\n---\n').data).toEqual({ title: 'B' })
  })

  it('turns YAML values into JSON', () => {
    const text = [
      '---',
      'date: 2026-12-05',
      'moment: 2026-12-05 10:30:00',
      'precise: 2026-12-05T10:30:00.25Z',
      'zoned: 2026-1-5 1:30:00 +2',
      'offset: 2026-12-05T10:30:00-05:30',
      'count: 3',
      'ratio: 0.5',
      'infinite: .inf',
      'negative: -.inf',
      'undefined: .nan',
      'missing: null',
      'flag: true',
      'answer: yes',
      '1: numeric key',
      'true: boolean key',
      'false: other boolean key',
      '~: null key',
      'nested: {list: [1, {a: b}]}',
      'binary: !!binary aGVsbG8=',
      'set: !!set {b, a, c}',
      'ordered: !!omap [{one: 1}, {two: 2}]',
      '---',
      '',
    ].join('\n')
    expect(splitFrontMatter(text).data).toEqual({
      date: '2026-12-05',
      moment: '2026-12-05T10:30:00',
      precise: '2026-12-05T10:30:00.250000+00:00',
      zoned: '2026-01-05T01:30:00+02:00',
      offset: '2026-12-05T10:30:00-05:30',
      count: 3,
      ratio: 0.5,
      infinite: 'inf',
      negative: '-inf',
      undefined: 'nan',
      missing: null,
      flag: true,
      answer: true,
      '1': 'numeric key',
      True: 'boolean key',
      False: 'other boolean key',
      None: 'null key',
      nested: { list: [1, { a: 'b' }] },
      binary: 'aGVsbG8=',
      set: ['a', 'b', 'c'],
      ordered: [
        ['one', 1],
        ['two', 2],
      ],
    })
  })
})
