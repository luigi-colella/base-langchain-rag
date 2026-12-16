/**
 * Hybrid retrieval of Chunks with the retrieval cutoff (docs/architecture.md#retrieval): a vector
 * search (HNSW index, cosine similarity) and a full-text search (`content_tsv`,
 * `plainto_tsquery`), 20 candidates each, over the Chunks of `indexed` Documents. A fused score
 * only tells a Chunk's rank, not its relevance, so the cutoff applies to the vector results
 * before the fusion; every full-text result matched every word of the query and passes. The
 * passing Chunks are fused with reciprocal rank fusion.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { Inject, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { DataSource } from 'typeorm'
import { EMBEDDINGS } from '../ai/tokens.js'
import type { Environment } from '../config/environment.js'

/** Chunks taken from each of the two searches before the cutoff and the fusion. */
export const CANDIDATES = 20

/** The constant of reciprocal rank fusion: a result at rank r scores 1 / (RRF_K + r). */
export const RRF_K = 60

/** A Chunk retrieved for a Question, with what a Citation shows of it. */
export interface RetrievedChunk {
  chunk_id: string
  document_id: string
  title: string
  heading_path: string
  content: string
}

interface VectorRow extends RetrievedChunk {
  similarity: number
}

const COLUMNS = `c.id AS chunk_id, c.document_id, d.title, c.heading_path, c.content`
const INDEXED = `JOIN documents d ON d.id = c.document_id AND d.status = 'indexed'`

export const VECTOR_SEARCH = `
  SELECT ${COLUMNS}, 1 - (c.embedding <=> $1::vector) AS similarity
  FROM chunks c ${INDEXED}
  ORDER BY c.embedding <=> $1::vector
  LIMIT $2`

export const FULL_TEXT_SEARCH = `
  SELECT ${COLUMNS}
  FROM chunks c ${INDEXED}
  WHERE c.content_tsv @@ plainto_tsquery('english', $1)
  ORDER BY ts_rank(c.content_tsv, plainto_tsquery('english', $1)) DESC, c.id
  LIMIT $2`

/** Fuse rankings, best first: each Chunk scores the sum of 1 / (RRF_K + rank) over the rankings. */
export function reciprocalRankFusion(...rankings: RetrievedChunk[][]): RetrievedChunk[] {
  const fused = new Map<string, { chunk: RetrievedChunk; score: number }>()
  for (const ranking of rankings) {
    ranking.forEach((chunk, index) => {
      const entry = fused.get(chunk.chunk_id) ?? { chunk, score: 0 }
      entry.score += 1 / (RRF_K + index + 1)
      fused.set(chunk.chunk_id, entry)
    })
  }
  // Sorting is stable: equal scores keep the vector ranking first.
  return [...fused.values()].sort((a, b) => b.score - a.score).map(({ chunk }) => chunk)
}

function retrieved({ chunk_id, document_id, title, heading_path, content }: RetrievedChunk): RetrievedChunk {
  return { chunk_id, document_id, title, heading_path, content }
}

@Injectable()
export class ChunkRetriever {
  private readonly minSimilarity: number
  private readonly topK: number

  constructor(
    private readonly dataSource: DataSource,
    @Inject(EMBEDDINGS) private readonly embeddings: Embeddings,
    config: ConfigService<Environment, true>,
  ) {
    this.minSimilarity = config.get('RETRIEVAL_MIN_SIMILARITY', { infer: true })
    this.topK = config.get('RETRIEVAL_TOP_K', { infer: true })
  }

  /** Up to `RETRIEVAL_TOP_K` Chunks for `query`, best first; empty when none passes the cutoff. */
  async retrieve(query: string): Promise<RetrievedChunk[]> {
    const vector = await this.embeddings.embedQuery(query)
    const [vectorRows, fullTextRows] = await Promise.all([
      this.dataSource.query<VectorRow[]>(VECTOR_SEARCH, [JSON.stringify(vector), CANDIDATES]),
      this.dataSource.query<RetrievedChunk[]>(FULL_TEXT_SEARCH, [query, CANDIDATES]),
    ])
    const relevant = vectorRows.filter((row) => row.similarity >= this.minSimilarity)
    return reciprocalRankFusion(relevant.map(retrieved), fullTextRows.map(retrieved)).slice(0, this.topK)
  }
}
