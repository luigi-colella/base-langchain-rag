import { describe, expect, it } from 'vitest'
import { defined } from '../../../src/server/common/defined.js'

describe('defined', () => {
  it('returns a value that is there', () => {
    expect(defined(0)).toBe(0)
  })

  it.each([null, undefined])('throws on %s', (value) => {
    expect(() => defined(value)).toThrow(TypeError)
  })
})
