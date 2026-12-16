/**
 * FM-28: a Document is deleted while an Answer citing it streams. The Answer completes, and its
 * Citation is stored without the Document: the cited Documents are locked when the Answer is
 * stored, and one already gone is stored as a deleted-document Citation.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chatHarness, CONVERSATION_ID, untilRunEnds } from '../support/chat-harness.js'
import { fakeDataSource } from '../support/database-fake.js'
import { DOCUMENT_ID, fakeGraph, ScriptedChatModel } from '../support/rag-fakes.js'

const DELETED_AT = new Date('2026-12-16T10:05:00Z')

describe('FM-28: Document deleted while an answer citing it is streaming', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('completes the Answer and stores its Citation as a deleted Document', async () => {
    let documentDeleted = false
    const { dataSource, query } = fakeDataSource([
      ['SELECT deleted_at FROM conversations', [{ deleted_at: null }]],
      ['SELECT * FROM conversations', [{ id: CONVERSATION_ID, title: 't', created_at: DELETED_AT, deleted_at: null }]],
      [
        'INSERT INTO messages',
        (parameters) => [
          { id: parameters[0], kind: 'question', content: parameters[3], answer_status: null, model_name: null, created_at: DELETED_AT },
          { id: parameters[1], kind: 'answer', content: parameters[4], answer_status: parameters[5], model_name: parameters[6], created_at: DELETED_AT },
        ],
      ],
      ['SELECT id FROM documents', () => (documentDeleted ? [] : [{ id: DOCUMENT_ID }])],
      ['INSERT INTO citations', (parameters) => [{ document_deleted_at: parameters[3] === null ? DELETED_AT : null }]],
    ])
    const model = new ScriptedChatModel(['Set the option before you start [1].'], { gated: true })
    harness = await chatHarness(fakeGraph(model), { dataSource })
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'zanzibar start')
    await model.streaming
    documentDeleted = true
    model.open()
    const events = await ended

    expect(events.at(-1)?.type).toBe('completed')
    const live = events.find((event) => event.type === 'answer')
    expect(live?.data).toMatchObject({ status: 'supported', citations: [{ marker: 1, document_id: DOCUMENT_ID }] })
    const stored = events.find((event) => event.type === 'stored')
    expect(stored?.type === 'stored' && stored.data.answer.answer).toMatchObject({
      status: 'supported',
      citations: [
        { marker: 1, document_id: null, title: null, excerpt: null, heading_path: null, document_deleted_at: DELETED_AT },
      ],
    })
    expect(query.mock.calls.some(([sql]) => sql.includes('FOR KEY SHARE') && sql.includes('documents'))).toBe(true)
  })
})
