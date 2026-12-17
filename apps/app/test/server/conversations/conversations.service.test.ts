import { describe, expect, it, vi } from 'vitest'
import {
  CONVERSATION_DELETED,
  CONVERSATION_DELETING,
  conversationTitle,
  RECENT_CONVERSATIONS,
  turns,
} from '../../../src/server/conversations/conversations.service.js'
import type { GraphAnswer } from '../../../src/server/rag/graph.js'
import { conversationsOver, statements } from '../../support/database-fake.js'
import { DOCUMENT_ID, retrieved } from '../../support/rag-fakes.js'

const ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'
const CREATED = new Date('2026-12-16T10:00:00Z')
const LATER = new Date('2026-12-16T10:05:00Z')
const conversation = { id: ID, title: 'When?', created_at: CREATED, deleted_at: null }
const deleted = { ...conversation, title: '', deleted_at: LATER }

describe('conversationTitle', () => {
  it('keeps the first line of the Question', () => {
    expect(conversationTitle('  When does it open?\nAnd close?')).toBe('When does it open?')
  })

  it('shortens a long first line to 100 characters', () => {
    const title = conversationTitle('q'.repeat(150))
    expect(title).toHaveLength(100)
    expect(title.endsWith('…')).toBe(true)
    expect(conversationTitle('q'.repeat(100))).toBe('q'.repeat(100))
  })
})

describe('turns', () => {
  it('pairs each Question with its Answer, dropping unanswered Questions and orphan Answers', () => {
    expect(
      turns([
        { kind: 'answer', content: 'orphan' },
        { kind: 'question', content: 'Q1' },
        { kind: 'question', content: 'Q2' },
        { kind: 'answer', content: 'A2' },
      ]),
    ).toEqual([{ question: 'Q2', answer: 'A2' }])
  })
})

describe('ConversationsService', () => {
  it('lists the 50 most recently active Conversations with a message', async () => {
    const rows = [{ id: ID, title: 'When?', created_at: CREATED, updated_at: LATER }]
    const { service, query } = conversationsOver([['FROM conversations c JOIN messages', rows]])
    await expect(service.recent()).resolves.toEqual(rows)
    expect(query.mock.calls[0]?.[1]).toEqual([RECENT_CONVERSATIONS])
  })

  describe('summary', () => {
    it('is active since its latest message', async () => {
      const { service } = conversationsOver([['FROM conversations WHERE id', [{ ...conversation, updated_at: LATER }]]])
      await expect(service.summary(ID)).resolves.toEqual({ id: ID, title: 'When?', created_at: CREATED, updated_at: LATER })
    })

    it('is active since its creation while it has no message', async () => {
      const { service } = conversationsOver([['FROM conversations WHERE id', [{ ...conversation, updated_at: null }]]])
      await expect(service.summary(ID)).resolves.toMatchObject({ updated_at: CREATED })
    })

    it('refuses an unknown Conversation, and a deleted one', async () => {
      await expect(conversationsOver([]).service.summary(ID)).rejects.toMatchObject({ code: 'conversation_not_found' })
      const { service } = conversationsOver([['FROM conversations WHERE id', [deleted]]])
      await expect(service.summary(ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
    })
  })

  it('returns the transcript, Questions first, with the Answers’ Citations', async () => {
    const question = { id: 'q1', kind: 'question', content: 'When?', answer_status: null, model_name: null, created_at: CREATED }
    const answer = { id: 'a1', kind: 'answer', content: 'At 9 [1].', answer_status: 'supported', model_name: 'm', created_at: CREATED }
    const citation = {
      marker: 1,
      chunk_id: 'c1',
      document_id: DOCUMENT_ID,
      title: 'Handbook',
      heading_path: '# Office',
      excerpt: 'At 9.',
      document_deleted_at: null,
    }
    const { service, query } = conversationsOver([
      ['SELECT * FROM conversations', [conversation]],
      ['FROM messages', [question, answer]],
      ['FROM citations', [{ message_id: 'a1', ...citation }]],
    ])
    await expect(service.transcript(ID)).resolves.toEqual([
      { id: 'q1', kind: 'question', content: 'When?', created_at: CREATED, answer: null },
      {
        id: 'a1',
        kind: 'answer',
        content: 'At 9 [1].',
        created_at: CREATED,
        answer: { message_id: 'a1', status: 'supported', model_name: 'm', citations: [citation] },
      },
    ])
    expect(statements(query)[1]).toContain(`ORDER BY created_at, CASE WHEN kind = 'question' THEN 0 ELSE 1 END`)
  })

  it('tells a deleted Conversation from an unknown or a live one', async () => {
    await expect(conversationsOver([]).service.isDeleted(ID)).resolves.toBe(false)
    await expect(conversationsOver([['deleted_at FROM', [conversation]]]).service.isDeleted(ID)).resolves.toBe(false)
    await expect(conversationsOver([['deleted_at FROM', [deleted]]]).service.isDeleted(ID)).resolves.toBe(true)
  })

  describe('open', () => {
    it('creates the Conversation titled after the Question, locked against deletion', async () => {
      const { service, query } = conversationsOver([['SELECT deleted_at', [conversation]]])
      await service.open(ID, 'When does it open?\nAnd close?')
      expect(query.mock.calls[0]?.[1]).toEqual([ID, 'When does it open?'])
      expect(statements(query)).toEqual([
        'INSERT INTO conversations (id, title) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
        'SELECT deleted_at FROM conversations WHERE id = $1 FOR KEY SHARE',
      ])
    })

    it('refuses a Question in a deleted Conversation', async () => {
      const { service } = conversationsOver([['SELECT deleted_at', [deleted]]])
      await expect(service.open(ID, 'Again?')).rejects.toMatchObject({
        code: 'invalid_argument',
        message: 'This conversation was deleted.',
      })
    })
  })

  it('reads the last three turns, oldest first', async () => {
    const latest = [
      { kind: 'answer', content: 'A4' },
      { kind: 'question', content: 'Q4' },
      { kind: 'answer', content: 'A3' },
      { kind: 'question', content: 'Q3' },
      { kind: 'answer', content: 'A2' },
      { kind: 'question', content: 'Q2' },
      { kind: 'answer', content: 'A1' },
    ]
    const { service, query } = conversationsOver([['FROM messages', latest]])
    await expect(service.history(ID)).resolves.toEqual([
      { question: 'Q2', answer: 'A2' },
      { question: 'Q3', answer: 'A3' },
      { question: 'Q4', answer: 'A4' },
    ])
    expect(query.mock.calls[0]?.[1]).toEqual([ID, 7])
  })

  describe('save', () => {
    const kept = retrieved('At 9.', 1)
    const gone = { ...retrieved('At 10.', 2), document_id: '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a' }
    const answer: GraphAnswer = {
      content: 'At 9 [1], or 10 [2].',
      status: 'supported',
      model_name: 'm',
      citations: [
        { marker: 1, chunk: kept },
        { marker: 2, chunk: gone },
      ],
    }
    const answered = { conversationId: ID, questionId: 'q1', answerId: 'a1', question: 'When?', answer }
    const messageRows = [
      { id: 'q1', kind: 'question', content: 'When?', answer_status: null, model_name: null, created_at: LATER },
      { id: 'a1', kind: 'answer', content: answer.content, answer_status: 'supported', model_name: 'm', created_at: LATER },
    ]

    it('stores the Question, the Answer and its Citations in one transaction, with the locks', async () => {
      const { service, query, transaction } = conversationsOver([
        ['SELECT * FROM conversations', [conversation]],
        ['INSERT INTO messages', messageRows],
        ['SELECT id FROM documents', [{ id: DOCUMENT_ID }]],
        ['INSERT INTO citations', (parameters) => [{ document_deleted_at: parameters[3] === null ? LATER : null }]],
      ])
      const stored = await service.save(answered)

      expect(transaction).toHaveBeenCalledTimes(1)
      const sql = statements(query)
      expect(sql[0]).toBe('SELECT * FROM conversations WHERE id = $1 FOR KEY SHARE')
      expect(sql[2]).toBe('SELECT id FROM documents WHERE id = ANY($1::uuid[]) FOR KEY SHARE')
      expect(query.mock.calls[1]?.[1]).toEqual(['q1', 'a1', ID, 'When?', answer.content, 'supported', 'm'])
      expect(query.mock.calls[2]?.[1]).toEqual([[DOCUMENT_ID, gone.document_id]])
      expect(query.mock.calls[3]?.[1]?.slice(1)).toEqual(['a1', 1, DOCUMENT_ID, kept.chunk_id, 'At 9.', '# Office'])
      expect(query.mock.calls[4]?.[1]?.slice(1)).toEqual(['a1', 2, null, gone.chunk_id, null, null])
      expect(stored.conversation).toEqual({ id: ID, title: 'When?', created_at: CREATED, updated_at: LATER })
      expect(stored.question).toEqual({ id: 'q1', kind: 'question', content: 'When?', created_at: LATER, answer: null })
      expect(stored.answer.answer?.citations).toEqual([
        {
          marker: 1,
          chunk_id: kept.chunk_id,
          document_id: DOCUMENT_ID,
          title: 'Handbook',
          heading_path: '# Office',
          excerpt: 'At 9.',
          document_deleted_at: null,
        },
        {
          marker: 2,
          chunk_id: gone.chunk_id,
          document_id: null,
          title: null,
          heading_path: null,
          excerpt: null,
          document_deleted_at: LATER,
        },
      ])
    })

    it('keeps a Citation without its deletion date when the database returns no row', async () => {
      const { service } = conversationsOver([
        ['SELECT * FROM conversations', [conversation]],
        ['INSERT INTO messages', messageRows],
      ])
      const stored = await service.save({ ...answered, answer: { ...answer, citations: [{ marker: 1, chunk: kept }] } })
      expect(stored.answer.answer?.citations[0]?.document_deleted_at).toBeNull()
    })

    it('refuses to store in a Conversation deleted meanwhile', async () => {
      const { service, query } = conversationsOver([['SELECT * FROM conversations', [deleted]]])
      await expect(service.save(answered)).rejects.toMatchObject({ code: 'conversation_deleted' })
      expect(query).toHaveBeenCalledTimes(1)
    })
  })

  describe('delete', () => {
    it('locks the Conversation, stops its answer, deletes its messages and keeps a tombstone', async () => {
      const { service, query, events } = conversationsOver([['SELECT * FROM conversations', [conversation]]])
      const order: string[] = []
      events.on(CONVERSATION_DELETING, (id: string) => {
        order.push(`deleting ${id} after ${String(query.mock.calls.length)} queries`)
      })
      events.on(CONVERSATION_DELETED, (id: string) => {
        order.push(`deleted ${id}`)
      })
      await service.delete(ID)
      expect(statements(query)).toEqual([
        'SELECT * FROM conversations WHERE id = $1 FOR UPDATE',
        'DELETE FROM messages WHERE conversation_id = $1',
        "UPDATE conversations SET title = '', deleted_at = now() WHERE id = $1",
      ])
      expect(order).toEqual([`deleting ${ID} after 1 queries`, `deleted ${ID}`])
    })

    it('refuses an unknown or a deleted Conversation, changing nothing', async () => {
      const deleting = vi.fn()
      const unknown = conversationsOver([])
      unknown.events.on(CONVERSATION_DELETING, deleting)
      await expect(unknown.service.delete(ID)).rejects.toMatchObject({ code: 'conversation_not_found' })
      const again = conversationsOver([['SELECT * FROM conversations', [deleted]]])
      await expect(again.service.delete(ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
      expect(again.query).toHaveBeenCalledTimes(1)
      expect(deleting).not.toHaveBeenCalled()
    })
  })
})
