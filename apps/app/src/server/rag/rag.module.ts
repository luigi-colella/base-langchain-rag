/** The RAG graph and what it is built from: the chat model, the embeddings and the retriever. */
import { Module } from '@nestjs/common'
import { chatModelProvider } from '../ai/chat-model.provider.js'
import { CHAT_MODEL, type ChatModel } from '../ai/tokens.js'
import { buildRagGraph } from './graph.js'
import { embeddingsProvider } from './rag-embeddings.js'
import { ChunkRetriever } from './retrieval.js'

export const RAG_GRAPH = Symbol('RAG_GRAPH')

export function ragGraphFactory(chatModel: ChatModel, retriever: ChunkRetriever) {
  return buildRagGraph(chatModel.model, (query) => retriever.retrieve(query), chatModel.name)
}

@Module({
  providers: [
    chatModelProvider,
    embeddingsProvider,
    ChunkRetriever,
    { provide: RAG_GRAPH, inject: [CHAT_MODEL, ChunkRetriever], useFactory: ragGraphFactory },
  ],
  exports: [RAG_GRAPH],
})
export class RagModule {}
