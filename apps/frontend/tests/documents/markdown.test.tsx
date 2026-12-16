import { render, screen } from '@testing-library/react'
import MarkdownIt from 'markdown-it'
import type { Token } from 'markdown-it'
import { describe, expect, test } from 'vitest'
import { renderMarkdown, renderTokens } from '../../src/documents/markdown.tsx'

function formatted(content: string) {
  return render(<div>{renderMarkdown(content)}</div>).container.firstElementChild as HTMLElement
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
      'Secondparagraph.',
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
    expect(loose?.getAttribute('start')).toBe('1')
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

  test('shows raw HTML as text', () => {
    const text = formatted(
      'Press <b>Start</b> <img src=x onerror="alert(1)">.\n\n<iframe src="https://example.com"></iframe>\n',
    )

    expect(text.querySelector('b, img, iframe')).toBeNull()
    expect(screen.getByText('Press <b>Start</b> <img src=x onerror="alert(1)">.')).toBeInTheDocument()
    expect(screen.getByText('<iframe src="https://example.com"></iframe>')).toBeInTheDocument()
  })

  test('leaves links with unsafe URLs as text', () => {
    const text = formatted(
      '[run](javascript:alert(1)) [script](vbscript:msgbox) [file](file:///etc/passwd) ' +
        '[page](data:text/html,<b>x</b>) <javascript:alert(1)>\n',
    )

    expect(text.querySelector('a')).toBeNull()
    expect(text.textContent).toContain('[run](javascript:alert(1))')
    expect(text.textContent).toContain('<javascript:alert(1)>')
  })

  test('renders the elements uploads refuse: code blocks as preformatted text, setext headings', () => {
    const text = formatted('```\nconst a = 1\n```\n\n    indented\n\nSetext\n======\n')

    expect(screen.getByRole('heading', { level: 1, name: 'Setext' })).toBeInTheDocument()

    expect([...text.querySelectorAll('pre > code')].map((code) => code.textContent)).toEqual([
      'const a = 1\n',
      'indented\n',
    ])
  })

  test('shows the children of an element it does not know, the text of any other token', () => {
    // `<p>inside</p>` retyped as tokens the renderer does not know, and an inline token without children.
    const parser = new MarkdownIt()
    const [open, inline, close] = parser.parse('inside', {}) as [Token, Token, Token]
    const [text] = inline.children as [Token]
    open.type = 'custom_open'
    text.type = 'custom'
    close.type = 'custom_close'
    const [, empty] = parser.parse('x', {}) as [Token, Token]
    empty.children = null
    const { container } = render(<div>{renderTokens([open, empty, inline, close])}</div>)

    expect(container.firstElementChild?.innerHTML).toBe('inside')
  })
})
