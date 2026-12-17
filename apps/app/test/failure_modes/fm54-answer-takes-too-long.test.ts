/**
 * FM-54: an Answer takes longer than the run timeout (180 seconds): the run fails with "The answer
 * took too long. Please ask again."; nothing is stored; the Conversation accepts the next Question.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { RUN_TIMEOUT_MS } from '../../src/server/chat/chat.service.js'
import { chatHarness, CONVERSATION_ID, untilRunEnds } from '../support/chat-harness.js'
import { fakeGraph, ScriptedChatModel } from '../support/rag-fakes.js'

describe('FM-54: answer takes too long', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('gives an Answer 180 seconds', () => {
    expect(RUN_TIMEOUT_MS).toBe(180_000)
  })

  it('fails the run at the timeout, stores nothing and accepts the next Question', async () => {
    const model = new ScriptedChatModel(['Never finished [1].', 'At 9:00 [1].'], { gated: true })
    harness = await chatHarness(fakeGraph(model), { timeoutMs: 50 })
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const accepted = await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    const events = await ended

    expect(events.at(-1)).toEqual({
      id: `${accepted.run_id}:${String(events.length - 1)}`,
      type: 'error',
      data: { run_id: accepted.run_id, code: 'answer_timeout', message: 'The answer took too long. Please ask again.' },
    })
    expect(harness.conversations.conversations.get(CONVERSATION_ID)?.messages).toEqual([])

    model.open()
    const next = untilRunEnds(await harness.chat.events(CONVERSATION_ID, events.at(-1)?.id))
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    expect((await next).at(-1)?.type).toBe('completed')
  })
})
