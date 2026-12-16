/** A `DataSource` whose queries answer by the first matching pattern of their SQL. */
import { EventEmitter2 } from '@nestjs/event-emitter'
import type { DataSource } from 'typeorm'
import { vi } from 'vitest'
import { ConversationsService } from '../../src/server/conversations/conversations.service.js'

export type Answers = [pattern: string, rows: unknown[] | ((parameters: unknown[]) => unknown[])][]

export function fakeDataSource(answers: Answers) {
  const query = vi.fn((sql: string, parameters: unknown[] = []) => {
    const answer = answers.find(([pattern]) => sql.includes(pattern))
    const rows = answer === undefined ? [] : answer[1]
    return Promise.resolve(typeof rows === 'function' ? rows(parameters) : rows)
  })
  const transaction = vi.fn((work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }))
  return { dataSource: { query, transaction } as unknown as DataSource, query, transaction }
}

export function conversationsOver(answers: Answers) {
  const fake = fakeDataSource(answers)
  const events = new EventEmitter2()
  return { ...fake, events, service: new ConversationsService(fake.dataSource, events) }
}

/** The SQL of every query, in order. */
export function statements(query: ReturnType<typeof fakeDataSource>['query']): string[] {
  return query.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim())
}
