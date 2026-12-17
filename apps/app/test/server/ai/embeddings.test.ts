import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { describe, expect, it, vi } from 'vitest'
import { createEmbeddings, GeminiEmbeddings } from '../../../src/server/ai/embeddings.provider.js'

function config(values: Record<string, unknown>) {
  return { get: (name: string) => values[name] } as never
}

describe('createEmbeddings', () => {
  it('uses deterministic fake embeddings of 768 dimensions with the fake models', async () => {
    const embeddings = createEmbeddings(config({ FAKE_AI_MODELS: true }))
    expect(embeddings).toBeInstanceOf(SyntheticEmbeddings)
    expect(await embeddings.embedQuery('text')).toHaveLength(768)
  })

  it('uses gemini-embedding-001 in 768 dimensions otherwise', () => {
    const embeddings = createEmbeddings(config({ FAKE_AI_MODELS: false, GOOGLE_API_KEY: 'key' }))
    expect(embeddings).toBeInstanceOf(GeminiEmbeddings)
    expect(embeddings).toMatchObject({ model: 'gemini-embedding-001', outputDimensionality: 768 })
  })
})

describe('GeminiEmbeddings', () => {
  function withClient(batchEmbedContents: (request: { requests: unknown[] }) => Promise<unknown>) {
    const embeddings = new GeminiEmbeddings({ apiKey: 'key', model: 'gemini-embedding-001', maxRetries: 0 })
    embeddings.maxBatchSize = 2
    Object.assign(embeddings, { client: { batchEmbedContents } })
    return embeddings
  }

  it('embeds the texts in batches, in order', async () => {
    const batch = vi.fn((request: { requests: unknown[] }) =>
      Promise.resolve({ embeddings: request.requests.map((_, index) => (index === 0 ? { values: [index] } : {})) }),
    )
    const vectors = await withClient(batch).embedDocuments(['a', 'b', 'c'])
    expect(vectors).toEqual([[0], [], [0]])
    expect(batch).toHaveBeenCalledTimes(2)
  })

  it('fails with the service error of a batch', async () => {
    const refused = Object.assign(new Error('Input too long.'), { status: 400 })
    await expect(withClient(() => Promise.reject(refused)).embedDocuments(['a'])).rejects.toBe(refused)
  })
})
