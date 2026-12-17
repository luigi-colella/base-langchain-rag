/** From uploaded text to what a Document stores: sanitized text, Fingerprint, title. */
import type { ScriptElement } from '../../shared/api.js'
import { uploadRejected } from '../common/api-error.js'
import { defined } from '../common/defined.js'
import { fingerprint } from '../markdown/fingerprint.js'
import { displayTitle, type FrontMatter, splitFrontMatter } from '../markdown/front-matter.js'
import { lineCount, removeScripts } from '../markdown/scripts.js'
import { MarkdownSplitter } from '../markdown/splitter.js'
import { describe, UnsupportedMarkdownError } from '../markdown/support.js'

/** A validated upload, analysed but not stored yet. */
export interface PreparedUpload {
  fileName: string
  sizeBytes: number
  /** The uploaded text, `<script>` elements included. */
  text: string
  scripts: ScriptElement[]
  /** The text without `<script>` elements: what a Document stores, front matter included. */
  sanitized: string
  fingerprint: string
  frontMatter: FrontMatter
  title: string
}

const splitter = new MarkdownSplitter()

/** The line of the uploaded file that is `line` of the text without scripts: removing an element joins its lines. */
function uploadedLine(line: number, scripts: readonly ScriptElement[]): number {
  let removed = 0
  for (const element of scripts) {
    if (line <= element.start_line - removed) {
      break
    }
    removed += element.end_line - element.start_line
  }
  return line + removed
}

/**
 * Refuse the upload if the text to index cannot be split (docs/architecture.md#supported-markdown).
 * The splitter reads the text without front matter, as ingestion does; the lines it reports are
 * turned back into lines of the uploaded file.
 */
async function refuseUnsupportedMarkdown(
  sanitized: string,
  frontMatter: FrontMatter,
  scripts: readonly ScriptElement[],
): Promise<void> {
  try {
    await splitter.split(frontMatter.body)
  } catch (error) {
    const { elements } = error as UnsupportedMarkdownError
    const frontMatterLines = sanitized.split('\n').length - frontMatter.body.split('\n').length
    const uploaded = elements.map((element) => ({ ...element, line: uploadedLine(element.line + frontMatterLines, scripts) }))
    throw uploadRejected(
      'UNSUPPORTED_MARKDOWN',
      `This file contains Markdown that is not supported yet: ${describe(uploaded)}. Remove or rewrite these parts and upload the file again.`,
    )
  }
}

/**
 * Remove `<script>` elements, then fingerprint and split the sanitized text. Throw the
 * `unsupported_markdown` refusal if the text holds Markdown that is not supported yet.
 */
export async function prepareUpload(fileName: string, sizeBytes: number, text: string): Promise<PreparedUpload> {
  const { elements: scripts, sanitized } = removeScripts(text)
  const frontMatter = splitFrontMatter(sanitized)
  await refuseUnsupportedMarkdown(sanitized, frontMatter, scripts)
  return {
    fileName,
    sizeBytes,
    text,
    scripts,
    sanitized,
    fingerprint: fingerprint(sanitized),
    frontMatter,
    title: displayTitle(frontMatter, fileName),
  }
}

function lineRange(element: ScriptElement): string {
  return element.start_line === element.end_line
    ? String(element.start_line)
    : `${String(element.start_line)}-${String(element.end_line)}`
}

function affectedLines(element: ScriptElement): string {
  const count = lineCount(element)
  return count === 1 ? `line ${String(element.start_line)}` : `lines ${lineRange(element)} (${String(count)} lines)`
}

/** The question asked before `<script>` elements are removed (docs/architecture.md#scripts). */
export function confirmationMessage(elements: readonly ScriptElement[]): string {
  const ranges = elements.map(lineRange).join(', ')
  const sentences =
    elements.length === 1
      ? [
          `This file contains 1 <script> element (${lineCount(defined(elements[0])) === 1 ? 'line' : 'lines'} ${ranges}).`,
          'It will be removed before upload.',
        ]
      : [`This file contains ${String(elements.length)} <script> elements (lines ${ranges}).`, 'They will be removed before upload.']
  for (const element of elements.filter((each) => !each.closed)) {
    sentences.push(
      `The <script> element at line ${String(element.start_line)} is not closed, so everything up to the end of its block will be removed: ${affectedLines(element)}.`,
    )
  }
  sentences.push('Continue?')
  return sentences.join(' ')
}
