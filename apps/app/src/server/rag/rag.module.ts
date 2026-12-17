/** The RAG graph and what it is built from: the chat model and the retriever. */
import { Module } from '@nestjs/common'
import { AiModule } from '../ai/ai.module.js'
import { CHAT_MODEL, type ChatModel } from '../ai/tokens.js'
import { buildRagGraph } from './graph.js'
import { ChunkRetriever } from './retrieval.js'

export const RAG_GRAPH = Symbol('RAG_GRAPH')

export function ragGraphFactory(chatModel: ChatModel, retriever: ChunkRetriever) {
  return buildRagGraph(chatModel.model, (query) => retriever.retrieve(query), chatModel.name)
}

@Module({
  imports: [AiModule],
  providers: [
    ChunkRetriever,
    { provide: RAG_GRAPH, inject: [CHAT_MODEL, ChunkRetriever], useFactory: ragGraphFactory },
  ],
  exports: [RAG_GRAPH],
})
export class RagModule {}
