import { ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings } from '@langchain/google-genai'
import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { ConfigService } from '@nestjs/config'
import { describe, expect, it } from 'vitest'
import { FAKE_ANSWER, FAKE_CHAT_MODEL_NAME, FakeChatModel, fakeReply } from '../../../src/server/ai/chat-model.fake.js'
import { chatModelFactory, createChatModel, modelDisplayName } from '../../../src/server/ai/chat-model.provider.js'
import { validateEnvironment } from '../../../src/server/config/environment.js'
import type { AppConfig } from '../../../src/server/infrastructure.js'
import { answerPrompt, rewritePrompt } from '../../../src/server/rag/prompts.js'
import { embeddingsFactory } from '../../../src/server/rag/rag-embeddings.js'
import { ragGraphFactory } from '../../../src/server/rag/rag.module.js'
import type { ChunkRetriever } from '../../../src/server/rag/retrieval.js'
import { retrieved } from '../../support/rag-fakes.js'

function configOf(variables: Record<string, string>): AppConfig {
  return new ConfigService(validateEnvironment({ POSTGRES_PASSWORD: 'x', ...variables }))
}

describe('the fake chat model', () => {
  it('returns the last Question to the rewrite step', () => {
    expect(fakeReply(rewritePrompt('And close?', [{ question: 'Open?', answer: 'At 9.' }]))).toBe('And close?')
  })

  it('answers every other prompt with the fixed Answer citing [1]', () => {
    expect(fakeReply(answerPrompt('When?', [retrieved()]))).toBe(FAKE_ANSWER)
    expect(fakeReply([new SystemMessage('Something else'), new HumanMessage('Last question: x')])).toBe(FAKE_ANSWER)
    expect(fakeReply([])).toBe(FAKE_ANSWER)
  })

  it('streams its reply word by word', async () => {
    const tokens: string[] = []
    for await (const chunk of await new FakeChatModel({}).stream(answerPrompt('When?', [retrieved()]))) {
      tokens.push(chunk.text)
    }
    expect(tokens.join('')).toBe(FAKE_ANSWER)
    expect(tokens[0]).toBe('This ')
    expect(tokens).toHaveLength(FAKE_ANSWER.split(' ').length)
  })

  it('answers without streaming, and is named fake-chat-model', async () => {
    const model = new FakeChatModel({})
    expect((await model.invoke(answerPrompt('When?', [retrieved()]))).text).toBe(FAKE_ANSWER)
    expect(model._llmType()).toBe(FAKE_CHAT_MODEL_NAME)
  })
})

describe('the chat model', () => {
  it('shows the model without its provider', () => {
    expect(modelDisplayName('google-genai:gemini-3.5-flash-lite')).toBe('gemini-3.5-flash-lite')
    expect(modelDisplayName('gemini')).toBe('gemini')
  })

  it('builds a Gemini model with the Google API key', async () => {
    const { model, name } = await createChatModel('google-genai:gemini-3.5-flash-lite', 'key')
    expect(model).toBeInstanceOf(ChatGoogleGenerativeAI)
    expect((model as ChatGoogleGenerativeAI).model).toBe('gemini-3.5-flash-lite')
    expect((model as ChatGoogleGenerativeAI).apiKey).toBe('key')
    expect(name).toBe('gemini-3.5-flash-lite')
  })

  it('stops the app on an unknown provider, or a provider without its package', async () => {
    await expect(createChatModel('nope:model', 'key')).rejects.toThrow()
    await expect(createChatModel('mistralai:mistral-large-latest', undefined)).rejects.toThrow()
  })

  it('answers with the fake model when FAKE_AI_MODELS is on', async () => {
    const chatModel = await chatModelFactory(configOf({ FAKE_AI_MODELS: 'true' }))
    expect(chatModel.model).toBeInstanceOf(FakeChatModel)
    expect(chatModel.name).toBe(FAKE_CHAT_MODEL_NAME)
  })

  it('answers with CHAT_MODEL otherwise', async () => {
    const chatModel = await chatModelFactory(configOf({ GOOGLE_API_KEY: 'key' }))
    expect(chatModel.model).toBeInstanceOf(ChatGoogleGenerativeAI)
    expect(chatModel.name).toBe('gemini-3.5-flash-lite')
  })
})

describe('the RAG module', () => {
  it('embeds with Gemini at 768 dimensions, or the fake embeddings', () => {
    const gemini = embeddingsFactory(configOf({ GOOGLE_API_KEY: 'key' }))
    expect(gemini).toBeInstanceOf(GoogleGenerativeAIEmbeddings)
    expect((gemini as GoogleGenerativeAIEmbeddings).outputDimensionality).toBe(768)
    expect(embeddingsFactory(configOf({ FAKE_AI_MODELS: 'true' }))).toBeInstanceOf(SyntheticEmbeddings)
  })

  it('builds the graph with the chat model and the retriever', async () => {
    const retriever = { retrieve: () => Promise.resolve([]) } as unknown as ChunkRetriever
    const graph = ragGraphFactory({ model: new FakeChatModel({}), name: FAKE_CHAT_MODEL_NAME }, retriever)
    const output = await graph.invoke({ question: 'When?', history: [] })
    expect(output.answer.status).toBe('not_found')
  })
})
