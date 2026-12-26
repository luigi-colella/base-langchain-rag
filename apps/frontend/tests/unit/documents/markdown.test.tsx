import { render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { passageRange } from '../../../src/documents/highlight.ts'
import { FormattedText } from '../../../src/documents/markdown.tsx'

function formatted(content: string, passage: { start: number; end: number } | null = null) {
  const range = passage === null ? null : passageRange(content, passage)
  return render(
    <div>
      <FormattedText content={content} range={range} />
    </div>,
  ).container.firstElementChild as HTMLElement
}

/** The highlighted texts when the passage runs from the code point of `from` to that of `to`, both in `content`. */
function marks(content: string, from: string, to: string) {
  const codePoint = (text: string) => Array.from(content.slice(0, content.indexOf(text))).length
  const text = formatted(content, { start: codePoint(from), end: codePoint(to) })
  return [...text.querySelectorAll('mark')].map((mark) => mark.textContent)
}

describe('the formatted text', () => {
  test('renders headings at their level, the sixth styled as the fifth', () => {
    const text = formatted('# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n')

    for (const [level, name] of ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].entries()) {
      expect(screen.getByRole('heading', { level: level + 1, name })).toBeInTheDocument()
    }
    expect(text.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(6)
  })

  test('renders paragraphs, a line break inside one as a space and a hard break as a break', () => {
    const text = formatted('First line\nsame paragraph.\n\nSecond  \nparagraph.\n')

    const paragraphs = [...text.querySelectorAll('p')]
    expect(paragraphs.map((paragraph) => paragraph.textContent)).toEqual([
      'First line\nsame paragraph.',
      'Second\nparagraph.',
    ])
    expect(paragraphs[1]?.querySelector('br')).not.toBeNull()
  })

  test('renders block quotes', () => {
    const text = formatted('> Quoted *text*.\n')

    expect(text.querySelector('blockquote p')?.textContent).toBe('Quoted text.')
  })

  test('renders bullet and ordered lists, tight items without paragraphs, loose items with', () => {
    const text = formatted('- one\n- two\n\n3. three\n4. four\n\n1) loose\n\n2) items\n')

    expect([...text.querySelectorAll('ul > li')].map((item) => item.innerHTML)).toEqual(['one', 'two'])
    const [tight, loose] = [...text.querySelectorAll('ol')]
    expect(tight?.getAttribute('start')).toBe('3')
    expect([...(tight?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual(['three', 'four'])
    expect(loose?.getAttribute('start')).toBeNull()
    expect(loose?.querySelectorAll('li > p')).toHaveLength(2)
  })

  test('renders thematic breaks as dividers', () => {
    const text = formatted('Above\n\n---\n\nBelow\n')

    expect(text.querySelectorAll('p')).toHaveLength(2)
    expect(text.querySelector('[class*="awsui_divider"]')).not.toBeNull()
  })

  test('renders emphasis, strong emphasis and inline code', () => {
    const text = formatted('Some *emphasis*, **strong** text and `code <b>`.\n')

    expect(text.querySelector('em')?.textContent).toBe('emphasis')
    expect(text.querySelector('strong')?.textContent).toBe('strong')
    expect(text.querySelector('code')?.textContent).toBe('code <b>')
  })

  test('renders links and autolinks as external links', () => {
    formatted('See [the guide](https://example.com/guide) or <https://example.com>.\n')

    const guide = screen.getByRole('link', { name: /the guide/ })
    expect(guide).toHaveAttribute('href', 'https://example.com/guide')
    expect(guide).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: /^https:\/\/example\.com/ })).toHaveAttribute('href', 'https://example.com')
  })

  test('shows an image as a link to it, labelled with its alternative text or its address', () => {
    const text = formatted('![A chart](https://example.com/chart.png) ![](https://example.com/plan.png)\n')

    expect(text.querySelector('img')).toBeNull()
    expect(screen.getByRole('link', { name: /A chart/ })).toHaveAttribute('href', 'https://example.com/chart.png')
    expect(screen.getByRole('link', { name: /plan\.png/ })).toHaveAttribute('href', 'https://example.com/plan.png')
  })

  test('shows raw HTML as text, an HTML block as a paragraph', () => {
    const text = formatted(
      'Press <b>Start</b> <img src=x onerror="alert(1)">.\n\n<iframe src="https://example.com"></iframe>\n\n' +
        '> <div>Quoted</div>\n\n- <div>\n',
    )

    expect(text.querySelector('b, img, iframe, div')).toBeNull()
    expect(screen.getByText('Press <b>Start</b> <img src=x onerror="alert(1)">.')).toBeInTheDocument()
    expect(screen.getByText('<iframe src="https://example.com"></iframe>').tagName).toBe('P')
    expect(screen.getByText('<div>Quoted</div>').tagName).toBe('P')
    expect(screen.getByText('<div>').tagName).toBe('LI')
  })

  test('leaves links and images with unsafe URLs as the text they are written as', () => {
    const text = formatted(
      '[run](javascript:alert(1)) [script](VBScript:msgbox) [*file*](file:///etc/passwd) ' +
        '[page](data:text/html,<b>x</b>) <javascript:alert(1)> ![chart](data:text/html,x)\n',
    )

    expect(text.querySelector('a, em, b')).toBeNull()
    expect(text.textContent).toBe(
      '[run](javascript:alert(1)) [script](VBScript:msgbox) [*file*](file:///etc/passwd) ' +
        '[page](data:text/html,<b>x</b>) <javascript:alert(1)> ![chart](data:text/html,x)',
    )
  })

  test('links to other URLs, images in data URLs included, as written', () => {
    formatted('[call](tel:123) [next](./next.md) ![dot](data:image/png;base64,AAAA)\n')

    expect(screen.getByRole('link', { name: /call/ })).toHaveAttribute('href', 'tel:123')
    expect(screen.getByRole('link', { name: /next/ })).toHaveAttribute('href', './next.md')
    expect(screen.getByRole('link', { name: /dot/ })).toHaveAttribute('href', 'data:image/png;base64,AAAA')
  })

  test('renders the elements uploads refuse: code blocks as preformatted text, setext headings', () => {
    const text = formatted('```\nconst a = 1\n```\n\n    indented\n\nSetext\n======\n')

    expect(screen.getByRole('heading', { level: 1, name: 'Setext' })).toBeInTheDocument()

    expect([...text.querySelectorAll('pre > code')].map((code) => code.textContent)).toEqual([
      'const a = 1\n',
      'indented\n',
    ])
  })

})

describe('the passage in the formatted text', () => {
  const CONTENT = [
    '🙂 Intro.',
    '',
    '## Hours of *the office*',
    '',
    "It opens at *nine o'clock* and [the help desk](https://example.com/desk) at ten.",
    '',
    '- Bring &amp; keep your badge',
    '- A &copy; laptop',
    '',
    '> Quoted line one',
    '> quoted line two',
    '',
    'Escaped \\*stars\\* and <b>raw</b> HTML, [a link](javascript:alert(1)) unsafe.',
    '',
  ].join('\n')

  test('is highlighted across a heading, emphasis, a link and a list item, after an astral character', () => {
    expect(marks(CONTENT, 'Hours', ' badge')).toEqual([
      'Hours of ',
      'the office',
      'It opens at ',
      "nine o'clock",
      ' and ',
      'the help desk',
      ' at ten.',
      'Bring & keep your',
    ])
  })

  test('starts and ends inside emphasis and inside link text', () => {
    expect(marks(CONTENT, "o'clock", 'desk](')).toEqual(["o'clock", ' and ', 'the help '])
  })

  test('starting inside the heading marker, highlights the heading text', () => {
    expect(marks(CONTENT, '# Hours', ' of')).toEqual(['Hours'])
  })

  test('starting inside the link address, highlights only what follows the link', () => {
    expect(marks(CONTENT, 'example.com/desk', 'ten')).toEqual([' at '])
  })

  test('starting inside a character reference, starts after it; one that cannot be placed highlights its text whole', () => {
    expect(marks(CONTENT, 'amp;', 'your')).toEqual([' keep '])
    expect(marks(CONTENT, 'copy;', ' laptop')).toEqual(['A © laptop'])
  })

  test('skips the block quote markers and escapes the text does not show', () => {
    expect(marks(CONTENT, 'line one', 'two')).toEqual(['line one\nquoted line '])
    expect(marks(CONTENT, 'stars', ' and <b>')).toEqual(['stars*'])
  })

  test('is highlighted inside raw HTML and unsafe links shown as text', () => {
    expect(marks(CONTENT, 'raw</b>', ' HTML')).toEqual(['raw', '</b>'])
    expect(marks(CONTENT, 'link](', ' unsafe')).toEqual(['link](javascript:alert(1))'])
  })
})
