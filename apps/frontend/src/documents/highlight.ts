/** A run of characters, inside the highlighted passage or not. */
export interface Run {
  text: string
  highlighted: boolean
}

/** Where a passage lies in a text, in UTF-16 code units: the unit of JavaScript strings and of the parser's positions. */
export interface Range {
  start: number
  end: number
}

/** The range of a passage whose `start` and `end` count code points, as the api does. */
export function passageRange(content: string, passage: Range): Range {
  const units = (codePoints: number) => Array.from(content).slice(0, codePoints).join('').length
  return { start: units(passage.start), end: units(passage.end) }
}

/**
 * `value`, the text parsed from `source` (the characters of the Document from `offset`), cut into
 * runs inside `range` or not. The parser drops some characters of the source (block quote markers,
 * indentation, backslashes of escapes, all but `&` of `&amp;`), so each character of the value is
 * looked for in order in the source. A value with a character the source does not hold (one
 * decoded from `&lt;` or `&#65;`) cannot be placed, and is highlighted whole if it overlaps.
 */
export function highlightRuns(value: string, source: string, offset: number, range: Range | null): Run[] {
  if (range === null) {
    return [{ text: value, highlighted: false }]
  }
  const runs: Run[] = []
  let cursor = 0
  for (const unit of value.split('')) {
    cursor = source.indexOf(unit, cursor)
    if (cursor === -1) {
      return [{ text: value, highlighted: offset < range.end && offset + source.length > range.start }]
    }
    const highlighted = offset + cursor >= range.start && offset + cursor < range.end
    cursor += 1
    const last = runs.at(-1)
    if (last?.highlighted === highlighted) {
      last.text += unit
    } else {
      runs.push({ text: unit, highlighted })
    }
  }
  return runs
}
