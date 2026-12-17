/**
 * Where a Chunk's text lies in its Document's text, to highlight a cited passage.
 *
 * A Chunk's text is not an exact passage of its Document (FM-46): the splitter strips lines,
 * drops blank lines and joins blocks with hard line breaks. It keeps every other character in
 * order (docs/architecture.md#supported-markdown), so a Chunk is found by its characters that are
 * not whitespace.
 */
import { defined } from '../common/defined.js'

/** A passage of a text: from `start` (included) to `end` (excluded), in code points. */
export interface PassageSpan {
  start: number
  end: number
}

const SPACE = /\s/u

/**
 * The first span of `content` with the characters of `passage`, whitespace aside. The span
 * starts at the passage's first character that is not whitespace and ends after its last one;
 * `null` when `passage` has no such character or is not in `content`.
 */
export function locatePassage(content: string, passage: string): PassageSpan | null {
  const characters = Array.from(content)
  const positions = characters.flatMap((character, index) => (SPACE.test(character) ? [] : [index]))
  const squeezed = positions.map((index) => defined(characters[index]))
  const needle = Array.from(passage).filter((character) => !SPACE.test(character))
  const found = needle.length === 0 ? -1 : indexOf(squeezed, needle)
  if (found < 0) {
    return null
  }
  return { start: defined(positions[found]), end: defined(positions[found + needle.length - 1]) + 1 }
}

/** Where `needle` first occurs in `haystack`, as sequences of code points. */
function indexOf(haystack: readonly string[], needle: readonly string[]): number {
  // Joined, a code point sequence is found at a code unit offset: count the code points before it.
  const joined = haystack.join('')
  const offset = joined.indexOf(needle.join(''))
  return offset < 0 ? -1 : Array.from(joined.slice(0, offset)).length
}
