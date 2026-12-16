/**
 * The embeddings of the Questions, bound to `EMBEDDINGS`: Gemini at 768 dimensions, or the fake
 * embeddings when `FAKE_AI_MODELS` is on (docs/architecture.md#models). They must be the ones the
 * ingestion embeds Chunks with: one provider of `EMBEDDINGS` serves both.
 */
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai'
import type { Embeddings } from '@langchain/core/embeddings'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import type { Provider } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { EMBEDDING_DIMENSIONS } from '../database/entities/chunk.entity.js'
import type { AppConfig } from '../infrastructure.js'
import { EMBEDDINGS } from '../ai/tokens.js'

export function embeddingsFactory(config: AppConfig): Embeddings {
  if (config.get('FAKE_AI_MODELS', { infer: true })) {
    return new SyntheticEmbeddings({ vectorSize: EMBEDDING_DIMENSIONS })
  }
  return new GoogleGenerativeAIEmbeddings({
    model: 'gemini-embedding-001',
    outputDimensionality: EMBEDDING_DIMENSIONS,
    apiKey: config.get('GOOGLE_API_KEY', { infer: true }),
  })
}

export const embeddingsProvider: Provider = { provide: EMBEDDINGS, inject: [ConfigService], useFactory: embeddingsFactory }
