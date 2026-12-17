/**
 * The checks on the content of an uploaded file, after its extension and size
 * (`markdown-file.pipe.ts`), in the order of docs/architecture.md#validation.
 */
import { uploadRejected } from '../common/api-error.js'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])

/** Bytes that Python's `bytes.strip()` removes: ASCII whitespace. */
const ASCII_WHITESPACE = new Set([0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d])

function isBlank(data: Buffer): boolean {
  const body = data.subarray(0, UTF8_BOM.length).equals(UTF8_BOM) ? data.subarray(UTF8_BOM.length) : data
  return body.every((byte) => ASCII_WHITESPACE.has(byte))
}

/**
 * Check the rules in order and return the text, without BOM and with `\n` line endings. Line
 * endings are normalized here, so the stored text and the line numbers reported to the user agree
 * with how the Markdown parser counts lines.
 */
export function decodeUpload(data: Buffer): string {
  if (isBlank(data)) {
    throw uploadRejected('EMPTY')
  }
  if (data.includes(0)) {
    throw uploadRejected('BINARY')
  }
  let text: string
  try {
    // Strict UTF-8; a leading BOM is removed.
    text = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw uploadRejected('NOT_UTF8')
  }
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
}
