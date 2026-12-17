/**
 * The Markdown that the splitter handles correctly, and what it does not handle yet
 * (docs/architecture.md#supported-markdown).
 *
 * The splitter reads the text line by line: it strips every line and takes any line starting
 * with `#` and a space for a heading. That is right for plain text with ATX headings and wrong
 * for code blocks, tables, raw HTML and several other elements. The text is parsed as
 * CommonMark (tables enabled) with markdown-it, and every element outside a short list of
 * supported ones is reported.
 *
 * Supported: paragraphs, ATX headings outside block quotes and lists, block quotes, lists whose
 * items hold at most one paragraph, thematic breaks, and any inline Markdown. Syntax outside
 * CommonMark (footnotes, math, admonitions) is read as the paragraph text it is.
 */
import MarkdownIt, { type Env, type MarkdownIt as Parser, type Token } from 'markdown-it'
import { defined } from '../common/defined.js'

export const FENCED_CODE_BLOCK = 'fenced code block'
export const INDENTED_CODE_BLOCK = 'indented code block'
export const TABLE = 'table'
export const HTML_BLOCK = 'HTML block or comment'
export const UNDERLINED_HEADING = 'heading underlined with === or ---'
export const NESTED_HEADING = 'heading inside a block quote or list'
export const NESTED_LIST = 'nested list'
export const COMPLEX_LIST_ITEM = 'list item with more than one paragraph or block'
export const LINK_REFERENCE_DEFINITION = 'link reference definition'
export const UNREADABLE_TEXT = 'text that the splitter cannot read correctly'

/** Lines named for each kind of element in a message; the others are counted. */
export const MAX_LINES_LISTED = 5

const REJECTED_BLOCKS: Record<string, string> = {
  fence: FENCED_CODE_BLOCK,
  code_block: INDENTED_CODE_BLOCK,
  table: TABLE,
  html_block: HTML_BLOCK,
}
/** The name of an unsupported block in a message; a block nobody thought of is refused too. */
export function blockName(type: string): string {
  return REJECTED_BLOCKS[type] ?? `Markdown element \`${type}\``
}

const LISTS = new Set(['bullet_list', 'ordered_list'])
const SETEXT_MARKUPS = new Set(['=', '-'])

/**
 * Names of the characters that are not printable, as in the Unicode database: the spaces and
 * the invisible format characters found in text. Any other one is named a control character.
 */
const CHARACTER_NAMES: Record<number, string> = {
  0x09: 'tab',
  0xa0: 'no-break space',
  0xad: 'soft hyphen',
  0x61c: 'arabic letter mark',
  0x1680: 'ogham space mark',
  0x180e: 'mongolian vowel separator',
  0x2000: 'en quad',
  0x2001: 'em quad',
  0x2002: 'en space',
  0x2003: 'em space',
  0x2004: 'three-per-em space',
  0x2005: 'four-per-em space',
  0x2006: 'six-per-em space',
  0x2007: 'figure space',
  0x2008: 'punctuation space',
  0x2009: 'thin space',
  0x200a: 'hair space',
  0x200b: 'zero width space',
  0x200c: 'zero width non-joiner',
  0x200d: 'zero width joiner',
  0x200e: 'left-to-right mark',
  0x200f: 'right-to-left mark',
  0x2028: 'line separator',
  0x2029: 'paragraph separator',
  0x202a: 'left-to-right embedding',
  0x202b: 'right-to-left embedding',
  0x202c: 'pop directional formatting',
  0x202d: 'left-to-right override',
  0x202e: 'right-to-left override',
  0x202f: 'narrow no-break space',
  0x205f: 'medium mathematical space',
  0x2060: 'word joiner',
  0x2066: 'left-to-right isolate',
  0x2067: 'right-to-left isolate',
  0x2068: 'first strong isolate',
  0x2069: 'pop directional isolate',
  0x3000: 'ideographic space',
  0xfeff: 'zero width no-break space',
}

/** Markdown that the splitter cannot process correctly yet, at a line counted from 1. */
export interface UnsupportedElement {
  name: string
  line: number
}

/** The text holds Markdown that the splitter cannot process correctly yet. */
export class UnsupportedMarkdownError extends Error {
  constructor(readonly elements: readonly UnsupportedElement[]) {
    super(describe(elements))
    this.name = 'UnsupportedMarkdownError'
  }
}

/** Where markdown-it found the link reference definitions; its own records have no line. */
const REFERENCE_LINES = 'referenceLines'

interface ParserEnv extends Env {
  [REFERENCE_LINES]?: number[]
}

function parser(): Parser {
  const markdown = new MarkdownIt('commonmark').enable('table')
  const { fn: reference } = markdown.block.ruler.__rules__.find((rule) => rule.name === 'reference') as {
    fn: (typeof markdown.block.ruler.__rules__)[number]['fn']
  }
  markdown.block.ruler.at('reference', (state, startLine, endLine, silent) => {
    const env = state.env as ParserEnv
    const count = (): number => Object.keys(env.references ?? {}).length
    const known = count()
    const matched = reference(state, startLine, endLine, silent)
    if (matched && count() > known) {
      ;(env[REFERENCE_LINES] ??= []).push(startLine)
    }
    return matched
  })
  return markdown
}

const PARSER = parser()

/** Parse the text as CommonMark with tables; return its tokens and the reference lines (from 0). */
export function parse(text: string): { tokens: Token[]; referenceLines: number[] } {
  const env: ParserEnv = {}
  const tokens = PARSER.parse(text, env)
  return { tokens, referenceLines: env[REFERENCE_LINES] ?? [] }
}

/** The indexes (from 0) of the lines that hold a heading. */
export function headingLines(tokens: readonly Token[]): Set<number> {
  const lines = new Set<number>()
  for (const token of tokens) {
    if (token.type === 'heading_open' && token.map !== null) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        lines.add(line)
      }
    }
  }
  return lines
}

/** A block of the syntax tree: an opening token with the blocks up to its closing token. */
interface BlockNode {
  type: string
  markup: string
  line: number
  children: BlockNode[]
}

function syntaxTree(tokens: readonly Token[]): BlockNode[] {
  const root: BlockNode[] = []
  const stack = [root]
  for (const token of tokens) {
    const siblings = defined(stack[stack.length - 1])
    if (token.nesting === -1) {
      stack.pop()
      continue
    }
    // Lines count from 1; some tokens inside a table have no map.
    const line = (token.map?.[0] ?? 0) + 1
    const node = { type: token.type.replace(/_open$/, ''), markup: token.markup, line, children: [] }
    siblings.push(node)
    if (token.nesting === 1) {
      stack.push(node.children)
    }
  }
  return root
}

function* blocks(
  nodes: readonly BlockNode[],
  inContainer: boolean,
  inListItem: boolean,
): Generator<UnsupportedElement> {
  for (const node of nodes) {
    if (node.type === 'paragraph' || node.type === 'hr') {
      continue
    }
    if (node.type === 'heading') {
      if (SETEXT_MARKUPS.has(node.markup)) {
        yield { name: UNDERLINED_HEADING, line: node.line }
      } else if (inContainer) {
        yield { name: NESTED_HEADING, line: node.line }
      }
    } else if (node.type === 'blockquote') {
      yield* blocks(node.children, true, inListItem)
    } else if (LISTS.has(node.type)) {
      if (inListItem) {
        yield { name: NESTED_LIST, line: node.line }
      } else {
        yield* listItems(node.children)
      }
    } else {
      yield { name: blockName(node.type), line: node.line }
    }
  }
}

/** List items hold at most one block that is not a list; a list inside is a nested list. */
function* listItems(items: readonly BlockNode[]): Generator<UnsupportedElement> {
  for (const item of items) {
    if (item.children.filter((child) => !LISTS.has(child.type)).length > 1) {
      yield { name: COMPLEX_LIST_ITEM, line: item.line }
    }
    yield* blocks(item.children, true, true)
  }
}

const NOT_PRINTABLE = /[\p{C}\p{Z}]/u

/** Whether the splitter removes the character: every one that is not printable, but a space. */
export function isRemovedCharacter(character: string): boolean {
  return character !== ' ' && NOT_PRINTABLE.test(character)
}

function codePoint(character: string): string {
  return defined(character.codePointAt(0)).toString(16).toUpperCase().padStart(4, '0')
}

function characterName(character: string): string {
  const name = CHARACTER_NAMES[defined(character.codePointAt(0))] ?? 'control'
  return `${name} character U+${codePoint(character)}`
}

function* characters(text: string): Generator<UnsupportedElement> {
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    for (const character of new Set(line)) {
      if (isRemovedCharacter(character)) {
        yield { name: characterName(character), line: index + 1 }
      }
    }
  }
}

/** The Markdown of `text` (lines split on `\n`) that the splitter cannot process, by line. */
export function findUnsupported(text: string): UnsupportedElement[] {
  const { tokens, referenceLines } = parse(text)
  const references = referenceLines.map((line) => ({ name: LINK_REFERENCE_DEFINITION, line: line + 1 }))
  const found = [...blocks(syntaxTree(tokens), false, false), ...references, ...characters(text)]
  return found.sort((first, second) => first.line - second.line)
}

function listLines(lines: readonly number[]): string {
  let listed = lines.slice(0, MAX_LINES_LISTED).join(', ')
  if (lines.length > MAX_LINES_LISTED) {
    listed += ` and ${String(lines.length - MAX_LINES_LISTED)} more`
  }
  return lines.length === 1 ? `line ${listed}` : `lines ${listed}`
}

/** Name each kind of element with its lines, in the order the kinds first appear. */
export function describe(elements: Iterable<UnsupportedElement>): string {
  const lines = new Map<string, number[]>()
  for (const element of elements) {
    const kind = lines.get(element.name) ?? []
    lines.set(element.name, kind)
    if (!kind.includes(element.line)) {
      kind.push(element.line)
    }
  }
  return [...lines].map(([name, numbers]) => `${name} (${listLines(numbers)})`).join(', ')
}
