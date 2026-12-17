import { describe, expect, it } from 'vitest'
import { lineCount, removeScripts } from '../../../src/server/markdown/scripts.js'

function elements(text: string): [number, number, boolean][] {
  return removeScripts(text).elements.map((element) => [element.start_line, element.end_line, element.closed])
}

describe('script removal (docs/architecture.md#scripts)', () => {
  it('leaves text without scripts unchanged', () => {
    const text = '# Title\n\nA paragraph with <b>bold</b> HTML.\n'
    expect(removeScripts(text)).toEqual({ elements: [], sanitized: text })
  })

  it('removes a script HTML block and reports its lines', () => {
    const removal = removeScripts('Intro\n\n<script>\nalert(1)\n</script>\n\nOutro\n')
    expect(removal.elements).toEqual([{ start_line: 3, end_line: 5, closed: true }])
    expect(removal.sanitized).toBe('Intro\n\n\n\nOutro\n')
  })

  it.each([
    '<SCRIPT>x</SCRIPT>',
    '<script type="module" src="x.js"></script>',
    "<Script\n  src='x.js'>\n</sCrIpT >",
    '<script src="x.js"/>',
    '<script/>',
  ])('ignores case and accepts attributes and self-closing tags: %j', (script) => {
    const removal = removeScripts(`Before\n\n${script}\n\nAfter\n`)
    expect(removal.elements).toHaveLength(1)
    expect(removal.sanitized).toBe('Before\n\n\n\nAfter\n')
  })

  it('does not take similar tag names for scripts', () => {
    const text = '<scripts>x</scripts>\n\n<noscript>y</noscript>\n'
    expect(removeScripts(text).sanitized).toBe(text)
  })

  it('removes inline scripts from their paragraph', () => {
    const text = 'Text <script>alert(1)</script> and <script src=x /> more.\n'
    expect(elements(text)).toEqual([
      [1, 1, true],
      [1, 1, true],
    ])
    expect(removeScripts(text).sanitized).toBe('Text  and  more.\n')
  })

  it('removes an inline script that spans lines', () => {
    const text = 'Para <script>\nalert(1)\n</script> end.\n'
    expect(elements(text)).toEqual([[1, 3, true]])
    expect(removeScripts(text).sanitized).toBe('Para  end.\n')
  })

  it('removes scripts in headings', () => {
    expect(removeScripts('# Title <script>a</script> #\n\nSub <script>b</script>\n---\n').sanitized).toBe(
      '# Title  #\n\nSub \n---\n',
    )
  })

  it('removes scripts inside containers', () => {
    const text = '> Quote <script>a</script>\n>\n> <script>\n> b\n> </script>\n\n- item <script>c</script>\n'
    expect(elements(text)).toEqual([
      [1, 1, true],
      [3, 5, true],
      [7, 7, true],
    ])
    expect(removeScripts(text).sanitized).toBe('> Quote \n>\n> \n\n- item \n')
  })

  it('removes a script inside another HTML block', () => {
    expect(removeScripts('<div>\n<script>x</script>\n</div>\n').sanitized).toBe('<div>\n\n</div>\n')
  })

  it.each([
    '```html\n<script>alert(1)</script>\n```\n',
    '~~~\n<script>\n~~~\n',
    '    <script>alert(1)</script>\n',
    'Use `<script>alert(1)</script>` in pages.\n',
    'Use ``<script>`` and `</script>`.\n',
    '\\<script>escaped\n',
    '![<script>x</script>](image.png)\n',
  ])('leaves scripts shown as code or text untouched: %j', (text) => {
    expect(removeScripts(text)).toEqual({ elements: [], sanitized: text })
  })

  it('removes only the raw HTML script on a line with inline code', () => {
    expect(removeScripts('Code `<script>` then <script>real()</script>.\n').sanitized).toBe('Code `<script>` then .\n')
  })

  it('extends an unclosed script block to the end of the document', () => {
    const removal = removeScripts('Intro\n\n<script>\nalert(1)\n\n# Not a heading\n\nmore\n')
    expect(removal.elements).toEqual([{ start_line: 3, end_line: 8, closed: false }])
    expect(lineCount(removal.elements[0] as never)).toBe(6)
    expect(removal.sanitized).toBe('Intro\n\n\n')
  })

  it('extends an unclosed script in a block quote to the end of the quote', () => {
    const text = '> <script>\n> alert(1)\n\nAfter\n'
    expect(elements(text)).toEqual([[1, 2, false]])
    expect(removeScripts(text).sanitized).toBe('> \n\nAfter\n')
  })

  it('extends an unclosed opening tag to the end of its block', () => {
    const text = '<div>\n<script src=x\n</div>\n\nAfter\n'
    expect(elements(text)).toEqual([[2, 3, false]])
    expect(removeScripts(text).sanitized).toBe('<div>\n\n\nAfter\n')
  })

  it('extends an unclosed inline script to the end of its paragraph', () => {
    const text = 'Para <script>alert(1)\nstill script\n\nNext paragraph\n'
    expect(elements(text)).toEqual([[1, 2, false]])
    expect(removeScripts(text).sanitized).toBe('Para \n\nNext paragraph\n')
  })

  it('does not take a stray closing tag for an element', () => {
    expect(removeScripts('Text </script> only.\n').elements).toEqual([])
  })

  it('repeats the removal until no script is left', () => {
    const removal = removeScripts('<scr<script></script>ipt>alert(1)</script>\n')
    expect(removal.elements).toHaveLength(1)
    expect(removal.sanitized.toLowerCase()).not.toContain('<script')
  })

  it('cleans crafted text that rebuilds a script block', () => {
    expect(removeScripts('<div>\n<scr<script>x</script>ipt>alert(1)</script>\n</div>\n').sanitized.toLowerCase()).not.toContain(
      '<script',
    )
  })
})
