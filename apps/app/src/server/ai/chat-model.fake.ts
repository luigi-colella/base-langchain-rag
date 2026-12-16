/**
 * The deterministic chat model of the end-to-end tests (docs/architecture.md#fake-models): the
 * rewrite step gets the last Question back, the answer step a fixed Answer citing `[1]`,
 * streamed word by word.
 */
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { BaseChatModel } from '@langchain/core/language_models/chat_models'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs'
import { LAST_QUESTION_LABEL, REWRITE_INSTRUCTIONS } from '../rag/prompts.js'

/** The model name shown with the fake model's Answers. */
export const FAKE_CHAT_MODEL_NAME = 'fake-chat-model'

/** The fake model's Answer to every Question that reaches it: it cites the first source. */
export const FAKE_ANSWER = 'This answer was written by the fake chat model of the end-to-end tests [1].'

/** The last Question unchanged for the rewrite step, `FAKE_ANSWER` for the answer step. */
export function fakeReply(messages: BaseMessage[]): string {
  const [first] = messages
  const last = messages.at(-1)
  if (first?.type === 'system' && first.text === REWRITE_INSTRUCTIONS && last !== undefined) {
    const text = last.text
    return text.slice(text.lastIndexOf(LAST_QUESTION_LABEL) + LAST_QUESTION_LABEL.length).trim()
  }
  return FAKE_ANSWER
}

export class FakeChatModel extends BaseChatModel {
  _llmType(): string {
    return FAKE_CHAT_MODEL_NAME
  }

  _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const text = fakeReply(messages)
    return Promise.resolve({ generations: [{ text, message: new AIMessage(text) }] })
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    _options: this['ParsedCallOptions'],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    // Each word keeps the space after it, so the pieces join back into the reply.
    for (const token of fakeReply(messages).split(/(?<= )/)) {
      const chunk = new ChatGenerationChunk({ text: token, message: new AIMessageChunk(token) })
      yield chunk
      await runManager?.handleLLMNewToken(token, undefined, undefined, undefined, undefined, { chunk })
    }
  }
}
