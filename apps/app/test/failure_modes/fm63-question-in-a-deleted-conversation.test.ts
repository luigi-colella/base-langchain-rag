/**
 * FM-63: a Question asked in a deleted Conversation (a stale tab, an old link) is refused with
 * "This conversation was deleted." (`invalid_argument`); the Conversation is not created again;
 * its messages, event stream and summary are 404 `conversation_deleted`.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { conversationsOver, statements } from '../support/database-fake.js'
import { chatHarness, CONVERSATION_ID } from '../support/chat-harness.js'
import { fakeGraph, replying } from '../support/rag-fakes.js'

describe('FM-63: Question in a deleted Conversation', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('refuses the Question without creating the Conversation again', async () => {
    const tombstone = { deleted_at: new Date() }
    const { service, query } = conversationsOver([['SELECT deleted_at', [tombstone]]])
    await expect(service.open(CONVERSATION_ID, 'Still there?')).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'This conversation was deleted.',
    })
    // Inserting does nothing for an existing id: the tombstone keeps its id, empty title and date.
    expect(statements(query)[0]).toContain('ON CONFLICT (id) DO NOTHING')
  })

  it('refuses the Question, the messages, the event stream and the summary', async () => {
    harness = await chatHarness(fakeGraph(replying('At 9 [1].')))
    const { chat, conversations } = harness
    await conversations.open(CONVERSATION_ID, 'First')
    await conversations.delete(CONVERSATION_ID)

    await expect(chat.ask(CONVERSATION_ID, 'Still there?')).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'This conversation was deleted.',
    })
    await expect(chat.messages(CONVERSATION_ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
    await expect(chat.events(CONVERSATION_ID, undefined)).rejects.toMatchObject({ code: 'conversation_deleted' })
    const summary = conversationsOver([
      ['FROM conversations WHERE id', [{ id: CONVERSATION_ID, title: '', created_at: new Date(), deleted_at: new Date() }]],
    ])
    await expect(summary.service.summary(CONVERSATION_ID)).rejects.toMatchObject({ code: 'conversation_deleted' })
  })
})
