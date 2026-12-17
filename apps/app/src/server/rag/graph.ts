/**
 * The two-step RAG graph (docs/architecture.md#question-flow): `rewrite` → `retrieve` →
 * `generate`, with at most two LLM calls per Question.
 *
 * - `rewrite` runs only for follow-up Questions and turns them into a standalone query; it is
 *   tagged `nostream`, so its tokens never reach the user.
 * - `retrieve` runs hybrid search with the retrieval cutoff. When no Chunk passes, `abstain`
 *   answers "Not found" without calling the model.
 * - `generate` answers from the retrieved Chunks with `[n]` citations; the Answer Status follows
 *   from the citations.
 *
 * Both `generate` and `abstain` end by writing the Answer on the custom stream channel: the last
 * graph event a run receives (docs/architecture.md#streaming).
 */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { Annotation, END, type LangGraphRunnableConfig, START, StateGraph } from '@langchain/langgraph'
import type { AnswerStatus } from '../../shared/api.js'
import { defined } from '../common/defined.js'
import { checkCitations, NOT_FOUND_MESSAGE } from './citations.js'
import { answerPrompt, rewritePrompt, type Turn } from './prompts.js'
import type { RetrievedChunk } from './retrieval.js'

/** The Chunks that pass the retrieval cutoff for a query, best first. */
export type Retrieve = (query: string) => Promise<RetrievedChunk[]>

/** A retrieved Chunk that the Answer cites with the marker `[marker]`. */
export interface CitedChunk {
  marker: number
  chunk: RetrievedChunk
}

/** The Answer to a Question: its text, status, Citations and the model that wrote it. */
export interface GraphAnswer {
  content: string
  status: AnswerStatus
  citations: CitedChunk[]
  /** `null` when no Chunk passed the retrieval cutoff and no model wrote the Answer. */
  model_name: string | null
}

/** The custom stream event that ends every run, with the Answer. */
export interface AnswerStreamEvent {
  type: 'answer'
  answer: GraphAnswer
}

const RagState = Annotation.Root({
  question: Annotation<string>,
  /** Earlier turns of the Conversation, oldest first; empty for a first Question. */
  history: Annotation<Turn[]>,
  /** The standalone query that `rewrite` wrote for a follow-up Question. */
  query: Annotation<string | undefined>,
  chunks: Annotation<RetrievedChunk[]>,
  answer: Annotation<GraphAnswer>,
})

type State = typeof RagState.State

/** What a run starts from: the Question and the Conversation so far. */
export interface RagInput {
  question: string
  history: Turn[]
}

function query(state: State): string {
  return state.query ?? state.question
}

function finish(answer: GraphAnswer, config: LangGraphRunnableConfig): Partial<State> {
  const event: AnswerStreamEvent = { type: 'answer', answer }
  config.writer?.(event)
  return { answer }
}

/** Compile the graph, answering with `chatModel` (named `modelName` to the user). */
export function buildRagGraph(chatModel: BaseChatModel, retrieve: Retrieve, modelName: string) {
  const rewriter = chatModel.withConfig({ tags: ['nostream'] })

  return new StateGraph(RagState)
    .addNode('rewrite', async (state: State) => {
      const message = await rewriter.invoke(rewritePrompt(state.question, state.history))
      return { query: message.text.trim() || state.question }
    })
    .addNode('retrieve', async (state: State) => ({ chunks: await retrieve(query(state)) }))
    .addNode('abstain', (_state: State, config: LangGraphRunnableConfig) =>
      finish({ content: NOT_FOUND_MESSAGE, status: 'not_found', citations: [], model_name: null }, config),
    )
    .addNode('generate', async (state: State, config: LangGraphRunnableConfig) => {
      const message = await chatModel.invoke(answerPrompt(query(state), state.chunks))
      const check = checkCitations(message.text, state.chunks.length)
      const content = check.status === 'not_found' ? NOT_FOUND_MESSAGE : message.text
      // The valid markers number the retrieved Chunks from 1.
      const citations = check.markers.map((marker) => ({ marker, chunk: defined(state.chunks[marker - 1]) }))
      return finish({ content, status: check.status, citations, model_name: modelName }, config)
    })
    .addConditionalEdges(START, (state: State) => (state.history.length > 0 ? 'rewrite' : 'retrieve'), [
      'rewrite',
      'retrieve',
    ])
    .addEdge('rewrite', 'retrieve')
    .addConditionalEdges('retrieve', (state: State) => (state.chunks.length > 0 ? 'generate' : 'abstain'), [
      'generate',
      'abstain',
    ])
    .addEdge('generate', END)
    .addEdge('abstain', END)
    .compile({ name: 'two-step-rag' })
}

export type RagGraph = ReturnType<typeof buildRagGraph>
