import { ConfigService } from '@nestjs/config'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { validateEnvironment } from '../../../src/server/config/environment.js'
import type { AppConfig } from '../../../src/server/infrastructure.js'
import {
  CANDIDATES,
  ChunkRetriever,
  FULL_TEXT_SEARCH,
  reciprocalRankFusion,
  VECTOR_SEARCH,
} from '../../../src/server/rag/retrieval.js'
import { retrieved } from '../../support/rag-fakes.js'

const a = retrieved('A', 1)
const b = retrieved('B', 2)
const c = retrieved('C', 3)
const d = retrieved('D', 4)

function retrieverOver(vectorRows: object[], fullTextRows: object[], topK = '6') {
  const query = vi.fn((sql: string, _parameters: unknown[]) => Promise.resolve(sql === VECTOR_SEARCH ? vectorRows : fullTextRows))
  const config: AppConfig = new ConfigService(validateEnvironment({ POSTGRES_PASSWORD: 'x', FAKE_AI_MODELS: 'true', RETRIEVAL_TOP_K: topK }))
  const embeddings = new SyntheticEmbeddings({ vectorSize: 4 })
  const retriever = new ChunkRetriever({ query } as unknown as DataSource, embeddings, config)
  return { retriever, query }
}

describe('ChunkRetriever', () => {
  it('runs both searches with the query, 20 candidates each', async () => {
    const { retriever, query } = retrieverOver([], [])
    await expect(retriever.retrieve('office hours')).resolves.toEqual([])
    const vectorCall = query.mock.calls.find(([sql]) => sql === VECTOR_SEARCH) as unknown as [string, unknown[]]
    expect(query).toHaveBeenCalledWith(FULL_TEXT_SEARCH, ['office hours', CANDIDATES])
    expect(JSON.parse(String(vectorCall[1][0]))).toHaveLength(4)
    expect(vectorCall[1][1]).toBe(CANDIDATES)
  })

  it('drops vector results below the cutoff, keeps every full-text result, and fuses them', async () => {
    const { retriever } = retrieverOver(
      [
        { ...a, similarity: 0.9 },
        { ...b, similarity: 0.6 },
        { ...c, similarity: 0.59 },
      ],
      [c, b],
    )
    await expect(retriever.retrieve('q')).resolves.toEqual([b, a, c])
  })

  it('keeps at most RETRIEVAL_TOP_K Chunks', async () => {
    const { retriever } = retrieverOver([{ ...a, similarity: 1 }], [b, c, d], '2')
    await expect(retriever.retrieve('q')).resolves.toEqual([a, b])
  })

  it('searches only Chunks of indexed Documents', () => {
    expect(VECTOR_SEARCH).toContain(`d.status = 'indexed'`)
    expect(FULL_TEXT_SEARCH).toContain(`d.status = 'indexed'`)
    expect(FULL_TEXT_SEARCH).toContain(`plainto_tsquery('english', $1)`)
    expect(VECTOR_SEARCH).toContain('<=>')
  })
})

describe('reciprocalRankFusion', () => {
  it('orders by the sum of the reciprocal ranks, ties in the order of the first ranking', () => {
    expect(reciprocalRankFusion([a, b, c], [c, b])).toEqual([c, b, a])
    expect(reciprocalRankFusion([a], [b])).toEqual([a, b])
  })
})
