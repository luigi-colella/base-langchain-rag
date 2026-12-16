/**
 * Citation validation and the Answer Status (docs/architecture.md#answer-status). An Answer cites
 * the numbered sources of its prompt with markers such as `[1]`, `[1][3]` or `[1, 3]`; its status
 * follows from the markers alone.
 */
import type { AnswerStatus } from '../database/entities/message.entity.js'

/** The Abstention: the whole Answer when the documents do not contain the answer. */
export const NOT_FOUND_MESSAGE = 'Not found in your documents.'

/** A citation marker: one or more source numbers in square brackets. */
const MARKERS = /\[(\d+(?:\s*,\s*\d+)*)\]/g

/** The status of an Answer and the source numbers it validly cites, in order of first use. */
export interface CitationCheck {
  status: AnswerStatus
  markers: number[]
}

function withoutFinalPeriod(text: string): string {
  return text.trim().replace(/\.+$/, '').toLowerCase()
}

/** Tell whether the answer is the Abstention, ignoring case and a final period. */
export function isAbstention(answer: string): boolean {
  return withoutFinalPeriod(answer) === withoutFinalPeriod(NOT_FOUND_MESSAGE)
}

/** Every source number cited by `answer`, once each, in order of first use. */
export function citedMarkers(answer: string): number[] {
  const numbers = [...answer.matchAll(MARKERS)].flatMap((match) => String(match[1]).split(',').map(Number))
  return [...new Set(numbers)]
}

/** The Answer Status of `answer`, written from `sourceCount` numbered sources. */
export function checkCitations(answer: string, sourceCount: number): CitationCheck {
  if (isAbstention(answer)) {
    return { status: 'not_found', markers: [] }
  }
  const markers = citedMarkers(answer)
  const valid = markers.filter((marker) => marker >= 1 && marker <= sourceCount)
  const supported = markers.length > 0 && valid.length === markers.length
  return { status: supported ? 'supported' : 'unsupported', markers: valid }
}
