/**
 * YAML front matter: kept out of the indexed text, its `title` names the Document
 * (docs/architecture.md#front-matter).
 *
 * The block is read as YAML 1.1, the version the documentation tools that write front matter
 * follow, and stored as JSON.
 */
import { isMap, isPair, isScalar, parseDocument, type Node, type Scalar, visit } from 'yaml'
import { defined } from '../common/defined.js'

export type JsonValue = boolean | number | string | null | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = Record<string, JsonValue>

const DELIMITER = '---'
const SET_TAG = 'tag:yaml.org,2002:set'

/** A file split into its front matter (if valid) and the text that is indexed. */
export interface FrontMatter {
  data: JsonObject | null
  body: string
}

/** The front matter's string `title`, else the file name. */
export function displayTitle(frontMatter: FrontMatter, fileName: string): string {
  const title = frontMatter.data?.title
  return typeof title === 'string' && title.trim() !== '' ? title.trim() : fileName
}

/** A YAML key or set member as text, written as Python writes it. */
function keyText(value: JsonValue): string {
  if (value === null) {
    return 'None'
  }
  if (typeof value === 'boolean') {
    return value ? 'True' : 'False'
  }
  return typeof value === 'string' ? value : JSON.stringify(value)
}

const TIMESTAMP =
  /^(\d{4}-\d{1,2}-\d{1,2})(?:(?:[Tt]|[ \t]+)(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d*))?[ \t]*(Z|[-+]\d{1,2}(?::?\d{2})?)?)?$/u

function twoDigits(value: string): string {
  return value.padStart(2, '0')
}

/** A YAML timestamp in ISO 8601, keeping its precision and time zone as written. */
function isoTimestamp(source: string): string {
  const [, date, hour, minute, second, fraction, zone] = defined(TIMESTAMP.exec(source.trim()))
  const [year, month, day] = defined(date).split('-') as [string, string, string]
  const isoDate = `${year}-${twoDigits(month)}-${twoDigits(day)}`
  if (hour === undefined) {
    return isoDate
  }
  const microseconds = (fraction ?? '').padEnd(6, '0').slice(0, 6)
  const time = `${twoDigits(hour)}:${defined(minute)}:${defined(second)}${/^0+$/u.test(microseconds) ? '' : `.${microseconds}`}`
  return `${isoDate}T${time}${zone === undefined ? '' : offset(zone)}`
}

function offset(zone: string): string {
  if (zone === 'Z') {
    return '+00:00'
  }
  const [, sign, hours, minutes] = defined(/^([-+])(\d{1,2}):?(\d{2})?$/u.exec(zone))
  return `${defined(sign)}${twoDigits(defined(hours))}:${minutes ?? '00'}`
}

function scalarToJson(scalar: Scalar): JsonValue {
  const { value } = scalar
  if (value instanceof Date) {
    return isoTimestamp(String(scalar.source))
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString('base64')
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return Number.isNaN(value) ? 'nan' : value > 0 ? 'inf' : '-inf'
  }
  return value as JsonValue
}

/** Turn a YAML node into JSON that PostgreSQL accepts; throw if a key is not a plain value. */
function toJson(node: unknown): JsonValue {
  if (isScalar(node)) {
    return scalarToJson(node)
  }
  if (isMap(node) && node.tag === SET_TAG) {
    return node.items.map((pair) => toJson(pair.key)).sort((first, second) => (keyText(first) < keyText(second) ? -1 : 1))
  }
  if (isMap(node)) {
    const entries = node.items.map((pair) => {
      if (!isScalar(pair.key)) {
        throw new Error('a front matter key must be a plain value')
      }
      return [keyText(toJson(pair.key)), toJson(pair.value)] as const
    })
    return Object.fromEntries(entries)
  }
  // A sequence: a list, or the pairs of `!!omap` and `!!pairs`.
  return (node as { items: unknown[] }).items.map((item) => (isPair(item) ? [toJson(item.key), toJson(item.value)] : toJson(item)))
}

function hasAlias(node: Node): boolean {
  let found = false
  visit(node, {
    Alias: () => {
      found = true
      return visit.BREAK
    },
  })
  return found
}

/** The YAML as a mapping; `null` if it is invalid, uses aliases or is not a mapping. */
function parseMapping(yamlText: string): JsonObject | null {
  const document = parseDocument(yamlText, { version: '1.1', uniqueKeys: false })
  const { contents } = document
  if (document.errors.length > 0) {
    return null
  }
  // Only blank lines and comments, or a null value.
  if (contents === null || (isScalar(contents) && contents.value === null)) {
    return {}
  }
  // An alias could multiply the size of the stored data.
  if (!isMap(contents) || hasAlias(contents)) {
    return null
  }
  try {
    return toJson(contents) as JsonObject
  } catch {
    return null
  }
}

/**
 * Split a YAML front matter block off the start of the text. The block starts on the first line
 * with `---` and ends at the next `---` line. If it is missing, unclosed, not valid YAML, uses
 * aliases or is not a mapping, the whole text is the body.
 */
export function splitFrontMatter(text: string): FrontMatter {
  const lines = text.split('\n')
  if (defined(lines[0]).trimEnd() !== DELIMITER) {
    return { data: null, body: text }
  }
  const closing = lines.findIndex((line, index) => index > 0 && line.trimEnd() === DELIMITER)
  if (closing < 0) {
    return { data: null, body: text }
  }
  const data = parseMapping(lines.slice(1, closing).join('\n'))
  if (data === null) {
    return { data: null, body: text }
  }
  return { data, body: lines.slice(closing + 1).join('\n') }
}
