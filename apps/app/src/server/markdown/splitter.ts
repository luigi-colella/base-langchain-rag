/**
 * Splitting a Document into Chunks (docs/architecture.md#supported-markdown).
 *
 * The text is split at every ATX heading, recording the headings above each section, as
 * LangChain's Python `MarkdownHeaderTextSplitter` does (LangChain.js has no such splitter): every
 * line is stripped, blank lines end a block, and the blocks of a section are joined with a hard
 * line break. `RecursiveCharacterTextSplitter` then cuts the sections longer than a Chunk. The
 * heading text leaves the Chunk's text and goes to its heading path.
 *
 * Text with Markdown that the splitter does not handle yet is refused before splitting
 * (`support.ts`). After splitting, the Chunks must hold every character of the text that is not
 * whitespace and not part of a heading, in order: a split that would lose, add or move text (a
 * case no rule foresaw) is refused too, naming the line where the text first differs (FM-45).
 */
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters'
import { findUnsupported, headingLines, parse, UNREADABLE_TEXT, UnsupportedMarkdownError } from './support.js'

/** Characters a Chunk may hold. */
export const CHUNK_SIZE = 1500

/** Joins the headings above a Chunk, outermost first (glossary: Heading Path). */
export const HEADING_PATH_SEPARATOR = ' › '

/** A passage of a Document and the headings above it. */
export interface Chunk {
  content: string
  headingPath: string
}

/** The ATX heading markers, longest first, so that `##` is not read as `#`. */
const HEADING_MARKERS = ['######', '#####', '####', '###', '##', '#']

/** The headings above a section, by level (1 to 6). */
type Headings = ReadonlyMap<number, string>

interface Section {
  content: string
  headings: Headings
}

function sameHeadings(first: Headings, second: Headings): boolean {
  return first.size === second.size && [...first].every(([level, text]) => second.get(level) === text)
}

function headingOf(line: string): { level: number; text: string } | null {
  const marker = HEADING_MARKERS.find(
    (candidate) => line.startsWith(candidate) && (line.length === candidate.length || line[candidate.length] === ' '),
  )
  return marker === undefined ? null : { level: marker.length, text: line.slice(marker.length).trim() }
}

/** The fence that opens a code block on this line, if it does. */
function openingFence(line: string): string | null {
  if (line.startsWith('```') && line.split('```').length === 2) {
    return '```'
  }
  return line.startsWith('~~~') ? '~~~' : null
}

/** The blocks of the text, each with the headings above it, as `MarkdownHeaderTextSplitter` reads them. */
function splitBlocks(text: string): Section[] {
  const blocks: Section[] = []
  let current: string[] = []
  let headings = new Map<number, string>()
  let currentHeadings: Headings = new Map()
  let fence: string | null = null
  const endBlock = (): void => {
    if (current.length > 0) {
      blocks.push({ content: current.join('\n'), headings: currentHeadings })
      current = []
    }
  }
  for (const line of text.split('\n').map((each) => each.trim())) {
    if (fence === null) {
      fence = openingFence(line)
    } else if (line.startsWith(fence)) {
      fence = null
    }
    if (fence !== null) {
      current.push(line)
      continue
    }
    const heading = headingOf(line)
    if (heading !== null) {
      headings = new Map([...headings].filter(([level]) => level < heading.level))
      headings.set(heading.level, heading.text)
      endBlock()
    } else if (line !== '') {
      current.push(line)
    } else {
      endBlock()
    }
    currentHeadings = new Map(headings)
  }
  endBlock()
  return blocks
}

/** Join the blocks under the same headings with a hard line break. */
function sections(text: string): Section[] {
  const joined: Section[] = []
  for (const block of splitBlocks(text)) {
    const last = joined[joined.length - 1]
    if (last !== undefined && sameHeadings(last.headings, block.headings)) {
      last.content += `  \n${block.content}`
    } else {
      joined.push({ ...block })
    }
  }
  return joined
}

function headingPath(headings: Headings): string {
  return [...headings]
    .sort(([first], [second]) => first - second)
    .map(([, text]) => text)
    .join(HEADING_PATH_SEPARATOR)
}

const SPACE = /\s/u

/**
 * The line (from 1) where the Chunks first differ from the text, else `null`. Only characters
 * that are not whitespace count, and heading lines are left out of the text.
 */
function firstChangedLine(text: string, chunks: readonly Chunk[]): number | null {
  const lines = text.split('\n')
  const headings = headingLines(parse(text).tokens)
  const expected = lines.flatMap((line, index) =>
    headings.has(index) ? [] : Array.from(line).filter((character) => !SPACE.test(character)).map((character) => ({ character, line: index + 1 })),
  )
  const actual = chunks.flatMap((chunk) => Array.from(chunk.content).filter((character) => !SPACE.test(character)))
  for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
    const wanted = expected[index]
    if (wanted === undefined) {
      // The Chunks hold more text: from which line cannot be told.
      return lines.findLastIndex((line) => line.trim() !== '') + 1
    }
    if (wanted.character !== actual[index]) {
      return wanted.line
    }
  }
  return null
}

/** Splits supported Markdown into Chunks that carry their heading path. */
export class MarkdownSplitter {
  private readonly chunks: RecursiveCharacterTextSplitter

  /** Make Chunks of at most `chunkSize` characters, without overlap. */
  constructor(chunkSize: number = CHUNK_SIZE) {
    this.chunks = new RecursiveCharacterTextSplitter({ chunkSize, chunkOverlap: 0 })
  }

  /**
   * Split the text into Chunks. Throw `UnsupportedMarkdownError` if the text holds Markdown the
   * splitter does not handle, or if the split would change the text.
   */
  async split(text: string): Promise<Chunk[]> {
    const unsupported = findUnsupported(text)
    if (unsupported.length > 0) {
      throw new UnsupportedMarkdownError(unsupported)
    }
    const chunks: Chunk[] = []
    for (const section of sections(text)) {
      const path = headingPath(section.headings)
      for (const content of await this.chunks.splitText(section.content)) {
        chunks.push({ content, headingPath: path })
      }
    }
    const changed = firstChangedLine(text, chunks)
    if (changed !== null) {
      throw new UnsupportedMarkdownError([{ name: UNREADABLE_TEXT, line: changed }])
    }
    return chunks
  }
}
