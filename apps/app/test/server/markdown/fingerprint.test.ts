import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { fingerprint } from '../../../src/server/markdown/fingerprint.js'

const TEXT = '# Café\n\nSome text.\n'

describe('fingerprint (docs/architecture.md#duplicates)', () => {
  it('is the SHA-256 of the normalized text', () => {
    expect(fingerprint(TEXT)).toBe(createHash('sha256').update(TEXT).digest('hex'))
  })

  it.each([
    ['a leading BOM', `\uFEFF${TEXT}`],
    ['CRLF line endings', TEXT.replaceAll('\n', '\r\n')],
    ['trailing spaces and tabs', '# Café \t\n\nSome text.  \n'],
    ['decomposed Unicode', TEXT.replace('é', 'é')],
  ])('ignores %s', (_name, variant) => {
    expect(fingerprint(variant)).toBe(fingerprint(TEXT))
  })

  it('counts leading whitespace and content changes', () => {
    expect(fingerprint(`  ${TEXT}`)).not.toBe(fingerprint(TEXT))
    expect(fingerprint(`${TEXT}More.\n`)).not.toBe(fingerprint(TEXT))
  })
})
