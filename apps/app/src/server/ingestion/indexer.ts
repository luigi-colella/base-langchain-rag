/**
 * Splitting a Document into Chunks and embedding them (docs/architecture.md#ingestion). Writing
 * them is the ingestion's: in one transaction with the Document's status.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { Inject, Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { EMBEDDINGS } from '../ai/embeddings.provider.js'
import { defined } from '../common/defined.js'
import type { ChunkEntity } from '../database/entities/chunk.entity.js'
import { MarkdownSplitter } from '../markdown/splitter.js'

/** A row of `chunks`, as ingestion writes it. */
export type ChunkRow = Omit<ChunkEntity, 'document'>

/**
 * A Chunk's id: derived from its Document, position and text, so that indexing the same text
 * again writes the same Chunks. Shaped as a name-based (version 5) UUID, as the API checks ids.
 */
export function chunkId(documentId: string, position: number, content: string): string {
  const bytes = createHash('sha256').update(JSON.stringify([documentId, position, content])).digest().subarray(0, 16)
  bytes[6] = (defined(bytes[6]) & 0x0f) | 0x50
  bytes[8] = (defined(bytes[8]) & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/** pgvector's text form of a vector: `[0.1,0.2,…]`. */
export function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(',')}]`
}

@Injectable()
export class Indexer {
  private readonly splitter = new MarkdownSplitter()

  constructor(@Inject(EMBEDDINGS) private readonly embeddings: Embeddings) {}

  /**
   * The Document's Chunks with their embeddings. Throw `UnsupportedMarkdownError`, before
   * anything is embedded, if the text cannot be split (FM-45).
   */
  async chunks(documentId: string, content: string): Promise<ChunkRow[]> {
    const chunks = await this.splitter.split(content)
    const vectors = await this.embeddings.embedDocuments(chunks.map((chunk) => chunk.content))
    return chunks.map((chunk, position) => ({
      id: chunkId(documentId, position, chunk.content),
      document_id: documentId,
      position,
      heading_path: chunk.headingPath,
      content: chunk.content,
      embedding: vectorLiteral(defined(vectors[position])),
    }))
  }
}
