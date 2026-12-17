import { FakeListChatModel } from '@langchain/core/utils/testing'
import { describe, expect, it } from 'vitest'
import { NOT_FOUND_MESSAGE } from '../../../src/server/rag/citations.js'
import { ANSWER_INSTRUCTIONS, REWRITE_INSTRUCTIONS } from '../../../src/server/rag/prompts.js'
import { FakeRetriever, fakeGraph, MODEL_NAME, replying, retrieved } from '../../support/rag-fakes.js'

describe('the RAG graph', () => {
  it('answers a first Question from the retrieved Chunks, without rewriting it', async () => {
    const model = new FakeListChatModel({ responses: ['Opens at 9:00 [2].'] })
    const retriever = new FakeRetriever([retrieved('A', 1), retrieved('B', 2)])
    const output = await fakeGraph(model, retriever).invoke({ question: 'When?', history: [] })
    expect(retriever.queries).toEqual(['When?'])
    expect(output.answer).toEqual({
      content: 'Opens at 9:00 [2].',
      status: 'supported',
      citations: [{ marker: 2, chunk: retrieved('B', 2) }],
      model_name: MODEL_NAME,
    })
  })

  it('rewrites a follow-up Question into the query, then answers it', async () => {
    const model = replying('  When does the office close?  ', 'At 17:00 [1].')
    const retriever = new FakeRetriever()
    const output = await fakeGraph(model, retriever).invoke({
      question: 'And close?',
      history: [{ question: 'When does it open?', answer: 'At 9:00 [1].' }],
    })
    expect(retriever.queries).toEqual(['When does the office close?'])
    expect(model.prompts.map(([system]) => system?.content)).toEqual([REWRITE_INSTRUCTIONS, ANSWER_INSTRUCTIONS])
    expect(model.prompts[1]?.[1]?.text).toContain('Question: When does the office close?')
    expect(output.answer.status).toBe('supported')
  })

  it('keeps the Question when the rewrite is empty', async () => {
    const retriever = new FakeRetriever()
    await fakeGraph(replying(' ', 'At 17:00 [1].'), retriever).invoke({
      question: 'And close?',
      history: [{ question: 'Open?', answer: 'At 9.' }],
    })
    expect(retriever.queries).toEqual(['And close?'])
  })

  it('answers the Abstention as Not found, without Citations', async () => {
    const output = await fakeGraph(replying('not found in your documents')).invoke({ question: 'Why?', history: [] })
    expect(output.answer).toEqual({ content: NOT_FOUND_MESSAGE, status: 'not_found', citations: [], model_name: MODEL_NAME })
  })

  it('ends with the Answer on the custom stream channel', async () => {
    const stream = await fakeGraph(replying('At 9 [1].')).stream({ question: 'When?', history: [] }, { streamMode: 'custom' })
    const events: unknown[] = []
    for await (const event of stream) {
      events.push(event)
    }
    expect(events).toEqual([{ type: 'answer', answer: expect.objectContaining({ status: 'supported' }) as unknown }])
  })
})
