/** Injection tokens of the AI models (docs/architecture.md#models). */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models'

/** The `ChatModel` that rewrites follow-up Questions and writes the Answers. */
export const CHAT_MODEL = Symbol('CHAT_MODEL')

/**
 * The `Embeddings` (`@langchain/core/embeddings`) of Chunks and Questions: Gemini, or the fake
 * embeddings when `FAKE_AI_MODELS` is on. Chunks and Questions must be embedded by the same model.
 */
export const EMBEDDINGS = Symbol('EMBEDDINGS')

/** A chat model and the name the user sees with its Answers. */
export interface ChatModel {
  model: BaseChatModel
  name: string
}
