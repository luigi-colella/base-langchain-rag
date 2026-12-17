/**
 * The AI models (docs/architecture.md#models): one chat model and one embeddings instance for the
 * whole app, so that the ingestion embeds Chunks with the model the retrieval embeds Questions with.
 */
import { Module } from '@nestjs/common'
import { chatModelProvider } from './chat-model.provider.js'
import { embeddingsProvider } from './embeddings.provider.js'
import { CHAT_MODEL, EMBEDDINGS } from './tokens.js'

@Module({
  providers: [chatModelProvider, embeddingsProvider],
  exports: [CHAT_MODEL, EMBEDDINGS],
})
export class AiModule {}
