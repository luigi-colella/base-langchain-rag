import { describe, expect, it } from 'vitest'
import { decodeUpload } from '../../../src/server/documents/validation.js'

function refusal(data: Buffer): unknown {
  try {
    decodeUpload(data)
  } catch (error) {
    return (error as { code: string }).code
  }
  return null
}

describe('decodeUpload (docs/architecture.md#validation)', () => {
  it('returns the text without BOM and with \\n line endings', () => {
    expect(decodeUpload(Buffer.from('\uFEFF# A\r\nB\rC\n'))).toBe('# A\nB\nC\n')
  })

  it.each([
    ['', 'empty'],
    [' \r\n\t\n', 'empty'],
    ['\uFEFF  \n', 'empty'],
    ['# A\u0000', 'binary'],
  ])('refuses %j as %s', (text, code) => {
    expect(refusal(Buffer.from(text))).toBe(code)
  })

  it('refuses text that is not UTF-8', () => {
    expect(refusal(Buffer.from('# Café\n', 'latin1'))).toBe('not_utf8')
  })
})
