/**
 * FM-56: the app stops while answering: the run fails with "The service restarted before the
 * answer was complete. Please ask again.", nothing is stored, and the event streams end. Runs live
 * in the process: after a restart the Conversation has no running answer and accepts Questions.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chatHarness, CONVERSATION_ID, untilStreamEnds } from '../support/chat-harness.js'
import { fakeGraph, replying, ScriptedChatModel } from '../support/rag-fakes.js'

describe('FM-56: the app stops while answering', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('fails the running answer at shutdown and ends the streams', async () => {
    const model = new ScriptedChatModel(['Never finished [1].'], { gated: true })
    const stopping = await chatHarness(fakeGraph(model))
    const stream = untilStreamEnds(await stopping.chat.events(CONVERSATION_ID, undefined))
    const accepted = await stopping.chat.ask(CONVERSATION_ID, 'When does the office open?')
    await model.streaming
    await stopping.moduleRef.close()
    const events = await stream

    expect(events.at(-1)?.data).toEqual({
      run_id: accepted.run_id,
      code: 'service_restarted',
      message: 'The service restarted before the answer was complete. Please ask again.',
    })
    expect(stopping.conversations.conversations.get(CONVERSATION_ID)?.messages).toEqual([])
  })

  it('stops a Question accepted but not yet answering', async () => {
    harness = await chatHarness(fakeGraph(replying('At 9 [1].')))
    let open: () => void = () => undefined
    const opened = new Promise<void>((resolve) => (open = resolve))
    const conversations = harness.conversations
    const original = conversations.open.bind(conversations)
    conversations.open = async (id, question) => {
      await opened
      return original(id, question)
    }
    const stream = untilStreamEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const asked = harness.chat.ask(CONVERSATION_ID, 'When?')
    await harness.chat.onApplicationShutdown()
    open()
    await asked
    expect(await stream).toEqual([])
    expect((await harness.chat.messages(CONVERSATION_ID)).messages).toEqual([])
  })

  it('accepts Questions in a new process', async () => {
    harness = await chatHarness(fakeGraph(replying('At 9 [1].')))
    await expect(harness.chat.ask(CONVERSATION_ID, 'When?')).resolves.toHaveProperty('run_id')
  })
})
