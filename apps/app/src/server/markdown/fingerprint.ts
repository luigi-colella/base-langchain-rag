/** Fingerprint of a Document's text, which identifies Duplicates (docs/architecture.md#duplicates). */
import { createHash } from 'node:crypto'

/** Version of the normalization rules below; stored with every Fingerprint. */
export const FINGERPRINT_VERSION = 1

/** SHA-256 (hex) of the text after normalizing BOM, line endings, trailing blanks and NFC. */
export function fingerprint(text: string): string {
  const normalized = text
    .replace(/^\uFEFF/u, '')
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/u, ''))
    .join('\n')
    .normalize('NFC')
  return createHash('sha256').update(normalized, 'utf8').digest('hex')
}
