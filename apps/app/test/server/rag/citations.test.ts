import { describe, expect, it } from 'vitest'
import { checkCitations, citedMarkers, isAbstention } from '../../../src/server/rag/citations.js'

describe('Answer Status', () => {
  it.each([
    ['a single marker', 'Opens at 9:00 [1].', 'supported', [1]],
    ['adjacent markers', 'Opens at 9:00 [1][3].', 'supported', [1, 3]],
    ['grouped markers', 'Opens at 9:00 [3, 1].', 'supported', [3, 1]],
    ['a repeated marker', 'Opens [2] at 9:00 [2].', 'supported', [2]],
    ['no marker', 'Opens at 9:00.', 'unsupported', []],
    ['a marker of no source', 'Opens at 9:00 [4].', 'unsupported', []],
    ['a valid and an invalid marker', 'Opens [1] at 9:00 [0].', 'unsupported', [1]],
    ['the Abstention', 'Not found in your documents.', 'not_found', []],
  ])('reads an Answer with %s', (_name, answer, status, markers) => {
    expect(checkCitations(answer, 3)).toEqual({ status, markers })
  })

  it('recognises the Abstention whatever its case and final period', () => {
    expect(isAbstention('  not FOUND in your documents  ')).toBe(true)
    expect(isAbstention('Not found in your documents...')).toBe(true)
    expect(isAbstention('Not found in your documents, sorry.')).toBe(false)
  })

  it('lists the cited numbers once each, in order of first use', () => {
    expect(citedMarkers('[2] then [1,2] and [3 , 1]')).toEqual([2, 1, 3])
  })
})
