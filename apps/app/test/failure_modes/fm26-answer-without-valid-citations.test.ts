/** FM-26: an Answer without citations, or citing a Chunk not retrieved, is "Unsupported". */
import { afterEach, describe, expect, it } from 'vitest'
import { chatHarness, CONVERSATION_ID, untilRunEnds } from '../support/chat-harness.js'
import { fakeGraph, replying } from '../support/rag-fakes.js'

describe('FM-26: Answer without valid citations', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it.each([
    'The office opens at 9:00.',
    'The office opens at 9:00 [2].',
    'The office opens at 9:00 [1], says the handbook [4].',
  ])('streams and stores "%s" as Unsupported', async (reply) => {
    harness = await chatHarness(fakeGraph(replying(reply)))
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    const events = await ended

    expect(events.find((event) => event.type === 'answer')?.data).toMatchObject({ status: 'unsupported' })
    const [, answer] = harness.conversations.conversations.get(CONVERSATION_ID)?.messages ?? []
    expect(answer).toMatchObject({ content: reply, answer: { status: 'unsupported' } })
  })
})
