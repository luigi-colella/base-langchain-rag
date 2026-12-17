/**
 * Finding and removing `<script>` elements in raw HTML (docs/architecture.md#scripts).
 *
 * The file is parsed as CommonMark with markdown-it. Only raw HTML counts: HTML blocks and
 * inline HTML tags. A `<script>` shown inside a code block or an inline code span is text and is
 * left untouched. Matching is case-insensitive and accepts attributes and the self-closing form.
 *
 * An element runs from its opening tag to the next closing tag in the same block. A `<script>`
 * that is never closed extends, as in CommonMark, to the end of its block: for an HTML block that
 * is the end of the document or of the enclosing block quote or list item.
 */
import MarkdownIt, { type MarkdownIt as Parser, type Token } from 'markdown-it'
import { defined } from '../common/defined.js'

/** An opening tag; one that never ends runs to the end of the text searched. */
const OPEN_TAG = /<script(?![^\s/>])[^>]*(?:>|$)/giu
const CLOSE_TAG = /<\/script\s*>/giu
const STARTS_WITH_OPEN_TAG = /^<script(?![^\s/>])[^>]*(?:>|$)/iu
const IS_CLOSE_TAG = /^<\/script\s*>$/iu

/** A `<script>` element of the file, by line numbers counted from 1. */
export interface ScriptElement {
  start_line: number
  end_line: number
  closed: boolean
}

/** Number of lines the element touches. */
export function lineCount(element: ScriptElement): number {
  return element.end_line - element.start_line + 1
}

/** The `<script>` elements of a text, and the text without them. */
export interface ScriptRemoval {
  elements: ScriptElement[]
  sanitized: string
}

interface Span {
  start: number
  end: number
  closed: boolean
}

/** Where an inline HTML tag is in its block's text: `Token.meta` of the tag. */
interface TagMeta {
  span: [number, number]
}

/** CommonMark, with the standard inline HTML rule also recording where each tag is. */
function parser(): Parser {
  const markdown = new MarkdownIt('commonmark')
  const { fn: htmlInline } = markdown.inline.ruler.__rules__.find((rule) => rule.name === 'html_inline') as {
    fn: (typeof markdown.inline.ruler.__rules__)[number]['fn']
  }
  markdown.inline.ruler.at('html_inline', (state, silent) => {
    const start = state.pos
    const matched = htmlInline(state, silent)
    if (matched && !silent) {
      defined(state.tokens[state.tokens.length - 1]).meta = { span: [start, state.pos] } satisfies TagMeta
    }
    return matched
  })
  return markdown
}

const PARSER = parser()

/** Offsets of the lines of a text split on `\n`, as markdown-it counts them. */
class Lines {
  readonly lines: string[]
  readonly starts: number[] = []

  constructor(readonly text: string) {
    this.lines = text.split('\n')
    let offset = 0
    for (const line of this.lines) {
      this.starts.push(offset)
      offset += line.length + 1
    }
  }

  /** Offset of the end of `line`, before its line break. */
  endOf(line: number): number {
    return defined(this.starts[line]) + defined(this.lines[line]).length
  }

  /** Index of the line that holds `offset`. */
  lineAt(offset: number): number {
    let low = 0
    let high = this.starts.length - 1
    while (low < high) {
      const middle = Math.floor((low + high + 1) / 2)
      if (defined(this.starts[middle]) <= offset) {
        low = middle
      } else {
        high = middle - 1
      }
    }
    return low
  }
}

/** The first match of `pattern` in `text[from:to]`, as if the text ended at `to`. */
function search(pattern: RegExp, text: string, from: number, to: number): RegExpExecArray | null {
  pattern.lastIndex = from
  return pattern.exec(text.slice(0, to))
}

/** Script elements in an HTML block, whose source lines are raw HTML from end to end. */
function spansInHtmlBlock(lines: Lines, block: Token): Span[] {
  const [first, last] = defined(block.map)
  const regionStart = defined(lines.starts[first])
  const regionEnd = lines.endOf(last - 1)
  const spans: Span[] = []
  let position = regionStart
  let opening: RegExpExecArray | null
  while ((opening = search(OPEN_TAG, lines.text, position, regionEnd)) !== null) {
    const openingEnd = opening.index + opening[0].length
    let span: Span
    if (opening[0].endsWith('/>')) {
      span = { start: opening.index, end: openingEnd, closed: true }
    } else {
      const closing = search(CLOSE_TAG, lines.text, openingEnd, regionEnd)
      span =
        closing === null
          ? { start: opening.index, end: regionEnd, closed: false }
          : { start: opening.index, end: closing.index + closing[0].length, closed: true }
    }
    spans.push(span)
    position = span.end
  }
  return spans
}

/** Script elements among the inline HTML tags of a block, as offsets in its content. */
function inlineTagSpans(inline: Token): Span[] {
  const spans: Span[] = []
  const tags = defined(inline.children).filter((child) => child.type === 'html_inline')
  const spanOf = (tag: Token): [number, number] => (tag.meta as unknown as TagMeta).span
  let index = 0
  while (index < tags.length) {
    const tag = defined(tags[index])
    index += 1
    if (!STARTS_WITH_OPEN_TAG.test(tag.content)) {
      continue
    }
    const [start, end] = spanOf(tag)
    if (tag.content.endsWith('/>')) {
      spans.push({ start, end, closed: true })
      continue
    }
    const closing = tags.findIndex((candidate, position) => position >= index && IS_CLOSE_TAG.test(candidate.content))
    if (closing < 0) {
      spans.push({ start, end: inline.content.length, closed: false })
      break
    }
    spans.push({ start, end: spanOf(defined(tags[closing]))[1], closed: true })
    index = closing + 1
  }
  return spans
}

const LEADING_SPACE = /^\s*/u

/**
 * Source offset of every offset of an inline token's content (and of its end).
 *
 * Each line of the content is the end of a source line with the container markers (`>`, list
 * indentation, `#`) and surrounding blanks removed, so it maps line by line.
 */
function contentToSource(lines: Lines, inline: Token, atxHeading: boolean): number[] {
  const firstLine = defined(inline.map)[0]
  const mapping: number[] = []
  for (const [index, contentLine] of inline.content.split('\n').entries()) {
    const line = firstLine + index
    const source = defined(lines.lines[line])
    const core = contentLine.trim()
    const lead = defined(LEADING_SPACE.exec(contentLine))[0].length
    let column: number
    if (atxHeading) {
      let afterMarkers = source.indexOf('#')
      const rest = source.slice(afterMarkers)
      afterMarkers += rest.length - rest.replace(/^#+/u, '').length
      column = source.indexOf(core, afterMarkers)
    } else {
      column = source.trimEnd().length - core.length
    }
    const base = defined(lines.starts[line]) + column
    // One more offset: the line break, or the end.
    for (let offset = 0; offset <= contentLine.length; offset++) {
      mapping.push(base + Math.min(Math.max(offset - lead, 0), core.length))
    }
  }
  return mapping
}

function spansInInline(lines: Lines, inline: Token, atxHeading: boolean): Span[] {
  const tagSpans = inlineTagSpans(inline)
  if (tagSpans.length === 0) {
    return []
  }
  const toSource = contentToSource(lines, inline, atxHeading)
  return tagSpans.map((span) => ({
    start: defined(toSource[span.start]),
    end: defined(toSource[span.end]),
    closed: span.closed,
  }))
}

function findSpans(text: string): { lines: Lines; spans: Span[] } {
  const lines = new Lines(text)
  const spans: Span[] = []
  const tokens = PARSER.parse(text, {})
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'html_block') {
      spans.push(...spansInHtmlBlock(lines, token))
    } else if (token.type === 'inline') {
      const atxHeading = defined(tokens[index - 1]).markup.startsWith('#')
      spans.push(...spansInInline(lines, token, atxHeading))
    }
  }
  return { lines, spans: spans.sort((first, second) => first.start - second.start) }
}

function without(text: string, spans: readonly Span[]): string {
  const kept: string[] = []
  let position = 0
  for (const span of spans) {
    kept.push(text.slice(position, span.start))
    position = span.end
  }
  kept.push(text.slice(position))
  return kept.join('')
}

/**
 * Find the `<script>` elements of a Markdown text (lines split on `\n`) and remove them.
 *
 * Removal repeats until no element is left, because removing one element can join the pieces of
 * another (`<scr<script></script>ipt>`). The elements reported are those of the text as given.
 */
export function removeScripts(text: string): ScriptRemoval {
  const found = findSpans(text)
  const elements = found.spans.map((span) => ({
    start_line: found.lines.lineAt(span.start) + 1,
    end_line: found.lines.lineAt(span.end - 1) + 1,
    closed: span.closed,
  }))
  let sanitized = text
  let { spans } = found
  while (spans.length > 0) {
    sanitized = without(sanitized, spans)
    ;({ spans } = findSpans(sanitized))
  }
  return { elements, sanitized }
}
