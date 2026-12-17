/**
 * FM-55: a Question asked while another of the same Conversation is being answered is refused
 * with `answer_in_progress`; the first Answer completes.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chatHarness, CONVERSATION_ID, untilRunEnds } from '../support/chat-harness.js'
import { fakeGraph, ScriptedChatModel } from '../support/rag-fakes.js'

describe('FM-55: Question while another is answered', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('refuses the second Question and completes the first Answer', async () => {
    const model = new ScriptedChatModel(['The office opens at 9:00 [1].'], { gated: true })
    harness = await chatHarness(fakeGraph(model))
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const first = harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    await expect(harness.chat.ask(CONVERSATION_ID, 'And close?')).rejects.toMatchObject({
      code: 'answer_in_progress',
      message: 'A question is already being answered in this conversation. Wait for its answer, then ask again.',
    })
    await first
    await model.streaming
    await expect(harness.chat.ask(CONVERSATION_ID, 'And close?')).rejects.toMatchObject({ code: 'answer_in_progress' })
    model.open()

    expect((await ended).at(-1)?.type).toBe('completed')
    expect(harness.conversations.conversations.get(CONVERSATION_ID)?.messages).toHaveLength(2)
  })
})
