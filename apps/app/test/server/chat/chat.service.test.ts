import { afterEach, describe, expect, it } from 'vitest'
import { ChatService, failureCode, RunStopped } from '../../../src/server/chat/chat.service.js'
import { Refusal } from '../../../src/server/common/api-error.js'
import { NOT_FOUND_MESSAGE } from '../../../src/server/rag/citations.js'
import type { RagGraph } from '../../../src/server/rag/graph.js'
import { chatHarness, CONVERSATION_ID, streamedText, untilRunEnds } from '../../support/chat-harness.js'
import { FakeRetriever, fakeGraph, MODEL_NAME, replying, retrieved } from '../../support/rag-fakes.js'

type Harness = Awaited<ReturnType<typeof chatHarness>>

describe('ChatService', () => {
  let harness: Harness | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
    harness = undefined
  })

  async function ask(graph: RagGraph, question = 'When does the office open?') {
    harness = await chatHarness(graph)
    const events = await harness.chat.events(CONVERSATION_ID, undefined)
    const ended = untilRunEnds(events)
    const accepted = await harness.chat.ask(CONVERSATION_ID, question)
    return { accepted, events: await ended, ...harness }
  }

  it('streams the Answer, its signals, then stores it', async () => {
    const { accepted, events, conversations } = await ask(fakeGraph(replying('It opens at 9:00 [1].')))

    expect(events.map((event) => event.type)).toEqual([
      'token',
      'token',
      'token',
      'token',
      'token',
      'answer',
      'stored',
      'completed',
    ])
    expect(events.map((event) => event.id)).toEqual(events.map((_event, index) => `${accepted.run_id}:${String(index)}`))
    expect(streamedText(events)).toBe('It opens at 9:00 [1].')
    expect(events[0]?.data).toEqual({ run_id: accepted.run_id, message_id: accepted.answer_id, text: 'It ' })
    const chunk = retrieved()
    expect(events[5]?.data).toEqual({
      run_id: accepted.run_id,
      message_id: accepted.answer_id,
      status: 'supported',
      model_name: MODEL_NAME,
      citations: [
        {
          marker: 1,
          chunk_id: chunk.chunk_id,
          document_id: chunk.document_id,
          title: 'Handbook',
          heading_path: '# Office',
          excerpt: chunk.content,
          document_deleted_at: null,
        },
      ],
    })
    expect(events[6]).toMatchObject({
      type: 'stored',
      data: {
        conversation: { id: CONVERSATION_ID, title: 'When does the office open?' },
        question: { id: accepted.question_id, kind: 'question', content: 'When does the office open?' },
        answer: { id: accepted.answer_id, kind: 'answer', content: 'It opens at 9:00 [1].' },
      },
    })
    const stored = conversations.conversations.get(CONVERSATION_ID)?.messages
    expect(stored?.map((message) => message.id)).toEqual([accepted.question_id, accepted.answer_id])
  })

  it('sends an Abstention that no model wrote as one token', async () => {
    const { events } = await ask(fakeGraph(replying(), new FakeRetriever([])))

    expect(events.map((event) => event.type)).toEqual(['token', 'answer', 'stored', 'completed'])
    expect(streamedText(events)).toBe(NOT_FOUND_MESSAGE)
    expect(events[1]?.data).toMatchObject({ status: 'not_found', model_name: null, citations: [] })
  })

  it('passes the earlier turns of the Conversation to the graph', async () => {
    const retriever = new FakeRetriever()
    const model = replying('It opens at 9:00 [1].', 'When does the office close?', 'At 17:00 [1].')
    harness = await chatHarness(fakeGraph(model, retriever))
    let ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    const last = (await ended).at(-1)
    ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, last?.id))
    await harness.chat.ask(CONVERSATION_ID, 'And close?')
    await ended

    expect(retriever.queries).toEqual(['When does the office open?', 'When does the office close?'])
    expect(model.prompts[1]?.[1]?.text).toContain(
      'User: When does the office open?\nAssistant: It opens at 9:00 [1].',
    )
  })

  it('fails a run whose graph gives no Answer', async () => {
    const empty = { stream: () => Promise.resolve([]) } as unknown as RagGraph
    const { events } = await ask(empty)

    expect(events.map((event) => event.type)).toEqual(['error'])
    expect(events[0]?.data).toMatchObject({
      code: 'answer_failed',
      message: 'The question could not be answered. Please try again.',
    })
  })

  it('returns the stored messages, and the Question being answered', async () => {
    const model = replying('It opens at 9:00 [1].')
    harness = await chatHarness(fakeGraph(model))
    const events = await harness.chat.events(CONVERSATION_ID, undefined)
    const ended = untilRunEnds(events)
    const accepted = await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')

    const during = await harness.chat.messages(CONVERSATION_ID)
    expect(during).toEqual({
      messages: [],
      active_run: {
        run_id: accepted.run_id,
        question_id: accepted.question_id,
        answer_id: accepted.answer_id,
        question: 'When does the office open?',
        started_at: expect.any(Date) as Date,
      },
    })
    await ended
    const after = await harness.chat.messages(CONVERSATION_ID)
    expect(after.active_run).toBeNull()
    expect(after.messages).toHaveLength(2)
  })

  it('reads a Conversation that was never asked as not found', async () => {
    harness = await chatHarness(fakeGraph(replying()))
    await expect(harness.chat.messages(CONVERSATION_ID)).rejects.toMatchObject({ code: 'conversation_not_found' })
  })

  it('keeps the latest run when a Question is refused', async () => {
    const { accepted, chat, conversations } = await ask(fakeGraph(replying('It opens at 9:00 [1].')))
    const conversation = conversations.conversations.get(CONVERSATION_ID) as { deleted_at: Date | null }
    conversation.deleted_at = new Date()
    await expect(chat.ask(CONVERSATION_ID, 'Again?')).rejects.toMatchObject({ code: 'invalid_argument' })
    conversation.deleted_at = null
    const replayed = await untilRunEnds(await chat.events(CONVERSATION_ID, `${accepted.run_id}:6`))
    expect(replayed.map((event) => event.type)).toEqual(['completed'])
  })

  it('ends the streams of a Conversation deleted after it was checked', async () => {
    harness = await chatHarness(fakeGraph(replying()))
    await harness.chat.endStreams(CONVERSATION_ID)
    const events = await harness.chat.events(CONVERSATION_ID, undefined)
    await expect(untilRunEnds(events)).resolves.toEqual([])
  })

  it('stops following when the client leaves, keeping the other followers', async () => {
    harness = await chatHarness(fakeGraph(replying('It opens at 9:00 [1].')))
    const events = await harness.chat.events(CONVERSATION_ID, undefined)
    const first = events.subscribe()
    const second = untilRunEnds(events)
    first.unsubscribe()
    await harness.chat.ask(CONVERSATION_ID, 'When does the office open?')
    await expect(second).resolves.toHaveLength(8)
  })

  it('stops nothing when a Conversation without a running answer is deleted', async () => {
    harness = await chatHarness(fakeGraph(replying()))
    await expect(harness.chat.stopRun(CONVERSATION_ID)).resolves.toBeUndefined()
  })
})

describe('failureCode', () => {
  it.each([
    [new RunStopped('answer_timeout'), 'answer_timeout'],
    [Refusal.conversationDeleted(), 'conversation_deleted'],
    [Refusal.conversationNotFound(), 'answer_failed'],
    [Object.assign(new Error('quota'), { status: 429 }), 'ai_quota_exhausted'],
    [new Error('boom'), 'answer_failed'],
  ])('reads %s as %s', (error, code) => {
    expect(failureCode(error)).toBe(code)
  })

  it('names the service', () => {
    expect(ChatService.name).toBe('ChatService')
  })
})

describe('ChatService tokens', () => {
  it('skips the empty pieces of a streamed Answer', async () => {
    const harness = await chatHarness(fakeGraph(replying('')))
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'When?')
    const events = await ended
    expect(events.map((event) => event.type)).toEqual(['token', 'answer', 'stored', 'completed'])
    expect(events[1]?.data).toMatchObject({ status: 'unsupported' })
    await harness.moduleRef.close()
  })
})
