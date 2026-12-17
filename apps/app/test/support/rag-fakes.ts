/** Fakes of the RAG pipeline: scripted chat models, retrieved Chunks and retrievers. */
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs'
import { buildRagGraph, type RagGraph } from '../../src/server/rag/graph.js'
import type { RetrievedChunk } from '../../src/server/rag/retrieval.js'

export const DOCUMENT_ID = '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e'

/** A Chunk of `DOCUMENT_ID`; `index` varies its id. */
export function retrieved(content = 'The office opens at 9:00.', index = 1): RetrievedChunk {
  return {
    chunk_id: `c0000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    document_id: DOCUMENT_ID,
    title: 'Handbook',
    heading_path: '# Office',
    content,
  }
}

/** A retriever that returns the same Chunks for every query, and records the queries. */
export class FakeRetriever {
  readonly queries: string[] = []

  constructor(private readonly chunks: RetrievedChunk[] = [retrieved()]) {}

  readonly retrieve = (query: string): Promise<RetrievedChunk[]> => {
    this.queries.push(query)
    return Promise.resolve(this.chunks)
  }
}

/** Resolves once `signal` is aborted: a model call that honours cancellation. */
function aborted(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => {
      reject(signal.reason as Error)
    })
  })
}

/**
 * A chat model that replies with its scripted replies in turn, streamed word by word, and records
 * its prompts. A reply that is an error is thrown. With a gate, the first reply waits after its
 * first word until the gate opens, or the call is cancelled.
 */
export class ScriptedChatModel extends BaseChatModel {
  readonly prompts: BaseMessage[][] = []
  private release: () => void = () => undefined
  private readonly gate: Promise<void> | null
  /** Resolves once the gated reply sent its first word. */
  readonly streaming: Promise<void>
  private started: () => void = () => undefined

  constructor(
    private readonly replies: (string | Error)[],
    { gated = false } = {},
  ) {
    super({})
    this.gate = gated ? new Promise((resolve) => (this.release = resolve)) : null
    this.streaming = new Promise((resolve) => (this.started = resolve))
  }

  open(): void {
    this.release()
  }

  _llmType(): string {
    return 'scripted'
  }

  async _generate(messages: BaseMessage[], options: this['ParsedCallOptions']): Promise<ChatResult> {
    let text = ''
    for await (const chunk of this._streamResponseChunks(messages, options)) {
      text += chunk.text
    }
    return { generations: [{ text, message: new AIMessage(text) }] }
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options: this['ParsedCallOptions'],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    this.prompts.push(messages)
    const reply = this.replies.shift() ?? ''
    if (reply instanceof Error) {
      throw reply
    }
    for (const [index, token] of reply.split(/(?<= )/).entries()) {
      if (index === 1 && this.gate !== null) {
        this.started()
        await Promise.race([this.gate, aborted(options.signal)])
      }
      const chunk = new ChatGenerationChunk({ text: token, message: new AIMessageChunk(token) })
      yield chunk
      await runManager?.handleLLMNewToken(token, undefined, undefined, undefined, undefined, { chunk })
    }
  }
}

/** A model replying `reply` to every call. */
export function replying(...replies: (string | Error)[]): ScriptedChatModel {
  return new ScriptedChatModel(replies)
}

export const MODEL_NAME = 'test-model'

export function fakeGraph(model: BaseChatModel, retriever = new FakeRetriever()): RagGraph {
  return buildRagGraph(model, retriever.retrieve, MODEL_NAME)
}
