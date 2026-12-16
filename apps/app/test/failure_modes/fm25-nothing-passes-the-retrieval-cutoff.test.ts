/** FM-25: no Chunk passes the retrieval cutoff: "Not found", without calling the chat model. */
import { ConfigService } from '@nestjs/config'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { validateEnvironment } from '../../src/server/config/environment.js'
import type { AppConfig } from '../../src/server/infrastructure.js'
import { NOT_FOUND_MESSAGE } from '../../src/server/rag/citations.js'
import { ChunkRetriever, VECTOR_SEARCH } from '../../src/server/rag/retrieval.js'
import { chatHarness, CONVERSATION_ID, streamedText, untilRunEnds } from '../support/chat-harness.js'
import { fakeDataSource } from '../support/database-fake.js'
import { FakeRetriever, fakeGraph, replying, retrieved } from '../support/rag-fakes.js'

describe('FM-25: nothing passes the retrieval cutoff', () => {
  let harness: Awaited<ReturnType<typeof chatHarness>> | undefined

  afterEach(async () => {
    await harness?.moduleRef.close()
  })

  it('retrieves nothing when every vector result is below the cutoff and no full-text result matches', async () => {
    const { dataSource } = fakeDataSource([[VECTOR_SEARCH, [{ ...retrieved(), similarity: 0.59 }]]])
    const config: AppConfig = new ConfigService(validateEnvironment({ POSTGRES_PASSWORD: 'x', FAKE_AI_MODELS: 'true' }))
    const retriever = new ChunkRetriever(dataSource, new SyntheticEmbeddings({ vectorSize: 768 }), config)
    await expect(retriever.retrieve('What is the capital of France?')).resolves.toEqual([])
  })

  it('answers "Not found" without calling the chat model, and stores it', async () => {
    const model = replying('never used [1].')
    harness = await chatHarness(fakeGraph(model, new FakeRetriever([])))
    const ended = untilRunEnds(await harness.chat.events(CONVERSATION_ID, undefined))
    await harness.chat.ask(CONVERSATION_ID, 'What is the capital of France?')
    const events = await ended

    expect(model.prompts).toEqual([])
    expect(streamedText(events)).toBe(NOT_FOUND_MESSAGE)
    expect(events.find((event) => event.type === 'answer')?.data).toMatchObject({
      status: 'not_found',
      model_name: null,
      citations: [],
    })
    expect(events.at(-1)?.type).toBe('completed')
    const [, answer] = harness.conversations.conversations.get(CONVERSATION_ID)?.messages ?? []
    expect(answer).toMatchObject({ content: NOT_FOUND_MESSAGE, answer: { status: 'not_found', model_name: null } })
  })
})
