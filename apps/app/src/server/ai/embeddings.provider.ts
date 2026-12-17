/**
 * The embedding model (docs/architecture.md#models), injected with the `EMBEDDINGS` token.
 *
 * Every environment uses the same model and dimensions: vectors from another model or size are
 * not comparable, and the `chunks.embedding` column stores exactly `EMBEDDING_DIMENSIONS`.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai'
import type { FactoryProvider } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Environment } from '../config/environment.js'
import { EMBEDDING_DIMENSIONS } from '../database/entities/chunk.entity.js'

export const EMBEDDINGS = Symbol('EMBEDDINGS')

export const EMBEDDING_MODEL = 'gemini-embedding-001'

interface BatchEmbedder {
  batchEmbedContents(request: { requests: unknown[] }): Promise<{ embeddings: { values?: number[] }[] }>
}

/**
 * Gemini embeddings whose batches fail with the service's error. The LangChain class answers a
 * failed batch with empty vectors, which would hide a rate limit or a refused document
 * (docs/architecture.md#ingestion) and store vectors of the wrong size.
 */
export class GeminiEmbeddings extends GoogleGenerativeAIEmbeddings {
  protected override async _embedDocumentsContent(documents: string[]): Promise<number[][]> {
    // The client and the request builder of the parent class are private.
    const self = this as unknown as { client: BatchEmbedder; _convertToContent(text: string): unknown }
    const batches: string[][] = []
    for (let start = 0; start < documents.length; start += this.maxBatchSize) {
      batches.push(documents.slice(start, start + this.maxBatchSize))
    }
    const responses = await Promise.all(
      batches.map((batch) => self.client.batchEmbedContents({ requests: batch.map((text) => self._convertToContent(text)) })),
    )
    return responses.flatMap((response) => response.embeddings.map((embedding) => embedding.values ?? []))
  }
}

/** Gemini embeddings, or deterministic fake ones when `FAKE_AI_MODELS` is set (docs/architecture.md#fake-models). */
export function createEmbeddings(config: ConfigService<Environment, true>): Embeddings {
  if (config.get('FAKE_AI_MODELS', { infer: true })) {
    return new SyntheticEmbeddings({ vectorSize: EMBEDDING_DIMENSIONS })
  }
  return new GeminiEmbeddings({
    apiKey: config.get('GOOGLE_API_KEY', { infer: true }),
    model: EMBEDDING_MODEL,
    outputDimensionality: EMBEDDING_DIMENSIONS,
  })
}

export const embeddingsProvider: FactoryProvider<Embeddings> = {
  provide: EMBEDDINGS,
  inject: [ConfigService],
  useFactory: createEmbeddings,
}
