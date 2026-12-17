/** Storing, reading and deleting Conversations on PostgreSQL. */
import { EventEmitter2 } from '@nestjs/event-emitter'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ConversationsService } from '../../src/server/conversations/conversations.service.js'
import type { GraphAnswer } from '../../src/server/rag/graph.js'
import { insertDocument, startDatabase, type TestDatabase, truncate } from './database.js'

const ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'
const DOCUMENT = 'a0000000-0000-4000-8000-000000000001'
const GONE = 'a0000000-0000-4000-8000-0000000000ff'
const CHUNK = 'c0000000-0000-4000-8000-000000000001'
const GONE_CHUNK = 'c0000000-0000-4000-8000-0000000000ff'
const ids = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const answer: GraphAnswer = {
  content: 'At 9 [1], or 10 [2].',
  status: 'supported',
  model_name: 'm',
  citations: [
    { marker: 1, chunk: { chunk_id: CHUNK, document_id: DOCUMENT, title: 'Guide', heading_path: '# Guide', content: 'At 9.' } },
    { marker: 2, chunk: { chunk_id: GONE_CHUNK, document_id: GONE, title: 'Old', heading_path: '# Old', content: 'At 10.' } },
  ],
}

describe('ConversationsService on PostgreSQL', () => {
  let database: TestDatabase
  let service: ConversationsService

  beforeAll(async () => {
    database = await startDatabase()
    service = new ConversationsService(database.dataSource, new EventEmitter2())
  })

  beforeEach(async () => {
    await truncate(database.dataSource)
    await insertDocument(database.dataSource, { id: DOCUMENT, title: 'Guide', fingerprint: 'f1' }, [
      { id: CHUNK, content: 'At 9.', embedding: new Array<number>(768).fill(0.1) },
    ])
  })

  afterAll(async () => {
    await database.stop()
  })

  async function ask(question: string, n: number) {
    await service.open(ID, question)
    return service.save({ conversationId: ID, questionId: ids(2 * n), answerId: ids(2 * n + 1), question, answer })
  }

  it('creates the Conversation at its first Question, stores the turns and reads them back', async () => {
    await service.open(ID, 'When does it open?\nPlease.')
    await expect(service.summary(ID)).resolves.toMatchObject({ id: ID, title: 'When does it open?' })
    await expect(service.recent()).resolves.toEqual([])

    const stored = await ask('When does it open?', 1)
    await ask('And close?', 2)

    expect(stored.answer.answer?.citations).toEqual([
      { marker: 1, chunk_id: CHUNK, document_id: DOCUMENT, title: 'Guide', heading_path: '# Guide', excerpt: 'At 9.', document_deleted_at: null },
      {
        marker: 2,
        chunk_id: GONE_CHUNK,
        document_id: null,
        title: null,
        heading_path: null,
        excerpt: null,
        document_deleted_at: expect.any(Date) as Date,
      },
    ])
    const transcript = await service.transcript(ID)
    expect(transcript.map((message) => message.id)).toEqual([ids(2), ids(3), ids(4), ids(5)])
    expect(transcript[1]?.answer?.citations).toEqual(stored.answer.answer?.citations)
    await expect(service.history(ID)).resolves.toEqual([
      { question: 'When does it open?', answer: answer.content },
      { question: 'And close?', answer: answer.content },
    ])
    const [recent] = await service.recent()
    expect(recent).toMatchObject({ id: ID, title: 'When does it open?' })
    expect(recent?.updated_at).toEqual(transcript[3]?.created_at)
  })

  it('deletes the messages and keeps a tombstone that refuses everything', async () => {
    await ask('When does it open?', 1)
    await service.delete(ID)

    const [row] = await database.dataSource.query<{ title: string; deleted_at: Date | null }[]>(
      'SELECT title, deleted_at FROM conversations WHERE id = $1',
      [ID],
    )
    expect(row?.title).toBe('')
    expect(row?.deleted_at).toBeInstanceOf(Date)
    await expect(database.dataSource.query('SELECT * FROM messages')).resolves.toEqual([])
    await expect(database.dataSource.query('SELECT * FROM citations')).resolves.toEqual([])
    await expect(service.isDeleted(ID)).resolves.toBe(true)
    await expect(service.delete(ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
    await expect(service.open(ID, 'Again?')).rejects.toMatchObject({ code: 'invalid_argument' })
    await expect(service.summary(ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
    await expect(service.recent()).resolves.toEqual([])
    await expect(
      service.save({ conversationId: ID, questionId: ids(8), answerId: ids(9), question: 'Late', answer }),
    ).rejects.toMatchObject({ code: 'conversation_deleted' })
  })

  it('refuses an unknown Conversation', async () => {
    await expect(service.summary(ID)).rejects.toMatchObject({ code: 'conversation_not_found' })
    await expect(service.isDeleted(ID)).resolves.toBe(false)
    await expect(service.delete(ID)).rejects.toMatchObject({ code: 'conversation_not_found' })
  })
})
