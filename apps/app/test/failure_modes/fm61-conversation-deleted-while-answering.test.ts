/**
 * FM-61: a Conversation is deleted while one of its Questions is answered: the answer is stopped
 * (its model call cancelled) and its run fails with "This conversation was deleted."; nothing is
 * stored; the deletion completes and the Conversation's event streams end.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chatHarness, CONVERSATION_ID, untilStreamEnds } from '../support/chat-harness.js'
import { fakeGraph, replying, ScriptedChatModel } from '../support/rag-fakes.js'

const DELETED = { code: 'conversation_deleted', message: 'This conversation was deleted.' }

describe('FM-61: Conversation deleted while answering', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('cancels the model call, fails the run, stores nothing and ends the streams', async () => {
    const model = new ScriptedChatModel(['Never finished [1].'], { gated: true })
    harness = await chatHarness(fakeGraph(model))
    const stream = untilStreamEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const accepted = await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    await model.streaming
    await harness.conversations.delete(CONVERSATION_ID)
    const events = await stream

    expect(events.at(-1)?.data).toEqual({ run_id: accepted.run_id, ...DELETED })
    expect(events.some((event) => event.type === 'stored')).toBe(false)
    expect(harness.conversations.conversations.get(CONVERSATION_ID)).toMatchObject({ title: '', messages: [] })
  })

  it('fails a run whose Answer is being stored when the deletion commits', async () => {
    harness = await chatHarness(fakeGraph(replying('At 9 [1].')))
    const { conversations } = harness
    let deleted: Promise<void> = Promise.resolve()
    conversations.beforeSave = () => {
      // The deletion locked the Conversation first: storing waits for it, then finds it deleted.
      deleted = conversations.delete(CONVERSATION_ID)
      return deleted
    }
    const stream = untilStreamEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const accepted = await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    const events = await stream
    await deleted

    expect(events.at(-1)?.data).toEqual({ run_id: accepted.run_id, ...DELETED })
    expect(conversations.conversations.get(CONVERSATION_ID)?.messages).toEqual([])
  })

  it('stops a Question accepted while the Conversation is being deleted', async () => {
    harness = await chatHarness(fakeGraph(replying('At 9 [1].')))
    const { conversations, chat } = harness
    await conversations.open(CONVERSATION_ID, 'First')
    let open: () => void = () => undefined
    const opened = new Promise<void>((resolve) => (open = resolve))
    const original = conversations.open.bind(conversations)
    conversations.open = async (id, question) => {
      await opened
      return original(id, question)
    }
    const asked = chat.ask(CONVERSATION_ID, 'When?')
    await chat.stopRun(CONVERSATION_ID)
    open()
    const accepted = await asked
    const events = untilStreamEnds(await chat.events(CONVERSATION_ID, undefined))
    await conversations.delete(CONVERSATION_ID)
    expect((await events).at(-1)?.data).toEqual({ run_id: accepted.run_id, ...DELETED })
  })
})
