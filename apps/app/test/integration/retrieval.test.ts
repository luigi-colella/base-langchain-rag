/** Hybrid retrieval on PostgreSQL: HNSW cosine search, full-text search, the cutoff and the fusion. */
import type { Embeddings } from '@langchain/core/embeddings'
import { ConfigService } from '@nestjs/config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validateEnvironment } from '../../src/server/config/environment.js'
import type { AppConfig } from '../../src/server/infrastructure.js'
import { ChunkRetriever } from '../../src/server/rag/retrieval.js'
import { insertDocument, startDatabase, type TestDatabase } from './database.js'

function vector(...leading: number[]): number[] {
  return [...leading, ...new Array<number>(768 - leading.length).fill(0)]
}

const INDEXED = 'a0000000-0000-4000-8000-000000000001'
const PROCESSING = 'a0000000-0000-4000-8000-000000000002'
const chunkId = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('ChunkRetriever on PostgreSQL', () => {
  let database: TestDatabase

  beforeAll(async () => {
    database = await startDatabase()
    await insertDocument(database.dataSource, { id: INDEXED, title: 'Guide', fingerprint: 'f1' }, [
      { id: chunkId(1), content: 'Opening hours of the office.', embedding: vector(1) },
      { id: chunkId(2), content: 'Set the zanzibar option first.', embedding: vector(0, 1) },
      { id: chunkId(3), content: 'Close enough to pass.', embedding: vector(0.6, 0.8) },
      { id: chunkId(4), content: 'Too far to pass.', embedding: vector(0.5, 0.866) },
    ])
    await insertDocument(database.dataSource, { id: PROCESSING, title: 'Draft', status: 'processing', fingerprint: 'f2' }, [
      { id: chunkId(5), content: 'The zanzibar draft.', embedding: vector(1) },
    ])
  })

  afterAll(async () => {
    await database.stop()
  })

  function retriever(topK = '6'): ChunkRetriever {
    const embeddings = { embedQuery: () => Promise.resolve(vector(1)) } as unknown as Embeddings
    const config: AppConfig = new ConfigService(
      validateEnvironment({ POSTGRES_PASSWORD: 'x', FAKE_AI_MODELS: 'true', RETRIEVAL_TOP_K: topK }),
    )
    return new ChunkRetriever(database.dataSource, embeddings, config)
  }

  it('fuses the vector results above the cutoff with the full-text matches, from indexed Documents only', async () => {
    const found = await retriever().retrieve('zanzibar')
    expect(found.map((chunk) => chunk.chunk_id)).toEqual([chunkId(1), chunkId(2), chunkId(3)])
    expect(found[1]).toEqual({
      chunk_id: chunkId(2),
      document_id: INDEXED,
      title: 'Guide',
      heading_path: '# Guide',
      content: 'Set the zanzibar option first.',
    })
  })

  it('keeps at most RETRIEVAL_TOP_K Chunks', async () => {
    await expect(retriever('1').retrieve('zanzibar')).resolves.toHaveLength(1)
  })
})
