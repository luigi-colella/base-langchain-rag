/**
 * FM-29 (server side): a Conversation that cites a deleted Document returns that Citation without
 * the Document's fields and with its deletion date, for the page to show "Deleted document"; asking
 * the Question again is a new Question of the Conversation.
 */
import { describe, expect, it } from 'vitest'
import { conversationsOver } from '../support/database-fake.js'

const ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'
const AT = new Date('2026-12-16T10:00:00Z')
const DELETED_AT = new Date('2026-12-17T08:00:00Z')

describe('FM-29: Conversation cites a deleted Document', () => {
  it('returns the Citation without the Document, with its deletion date', async () => {
    const { service } = conversationsOver([
      ['SELECT * FROM conversations', [{ id: ID, title: 'When?', created_at: AT, deleted_at: null }]],
      ['FROM messages', [{ id: 'a1', kind: 'answer', content: 'At 9 [1].', answer_status: 'supported', model_name: 'm', created_at: AT }]],
      [
        'FROM citations',
        [
          {
            message_id: 'a1',
            marker: 1,
            chunk_id: 'c1',
            document_id: null,
            title: null,
            heading_path: null,
            excerpt: null,
            document_deleted_at: DELETED_AT,
          },
        ],
      ],
    ])
    const [answer] = await service.transcript(ID)
    expect(answer?.answer?.citations).toEqual([
      {
        marker: 1,
        chunk_id: 'c1',
        document_id: null,
        title: null,
        heading_path: null,
        excerpt: null,
        document_deleted_at: DELETED_AT,
      },
    ])
  })
})
