/**
 * FM-32: the AI quota is exhausted during a Question, by the chat model or by the query
 * embedding: the run fails with "The AI service quota is exhausted, try again later"; nothing is
 * stored.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { RagGraph } from '../../src/server/rag/graph.js'
import { buildRagGraph } from '../../src/server/rag/graph.js'
import { chatHarness, CONVERSATION_ID, untilRunEnds } from '../support/chat-harness.js'
import { fakeGraph, MODEL_NAME, replying } from '../support/rag-fakes.js'

function quotaError(): Error {
  // Google's client error for HTTP 429, as LangChain passes it on.
  return Object.assign(new Error('[429 Too Many Requests] Resource has been exhausted'), { status: 429 })
}

describe('FM-32: AI quota exhausted during a Question', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  async function ask(graph: RagGraph) {
    harness = await chatHarness(graph)
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    const accepted = await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    return { accepted, events: await ended }
  }

  it.each([
    ['the chat model', fakeGraph(replying(quotaError()))],
    ['the query embedding', buildRagGraph(replying(), () => Promise.reject(quotaError()), MODEL_NAME)],
  ])('fails the run when %s has no quota left, storing nothing', async (_name, graph) => {
    const { accepted, events } = await ask(graph)

    expect(events.map((event) => event.type)).toEqual(['error'])
    expect(events[0]?.data).toEqual({
      run_id: accepted.run_id,
      code: 'ai_quota_exhausted',
      message: 'The AI service quota is exhausted, try again later',
    })
    expect(harness?.conversations.conversations.get(CONVERSATION_ID)?.messages).toEqual([])
  })
})
