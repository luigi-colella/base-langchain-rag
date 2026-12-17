/**
 * The chat model, built when the app starts (docs/architecture.md#models): `CHAT_MODEL` in
 * LangChain's `<provider>:<model>` notation through `initChatModel`, so that an unknown provider
 * or a missing integration package stops the app at once; the fake chat model when
 * `FAKE_AI_MODELS` is on.
 */
import { Logger, type Provider } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { initChatModel } from 'langchain'
import type { AppConfig } from '../infrastructure.js'
import { FAKE_CHAT_MODEL_NAME, FakeChatModel } from './chat-model.fake.js'
import { CHAT_MODEL, type ChatModel } from './tokens.js'

const GEMINI_PROVIDER = 'google-genai'

/** The model's name without its provider, as shown to the user. */
export function modelDisplayName(chatModel: string): string {
  const separator = chatModel.indexOf(':')
  return separator === -1 ? chatModel : chatModel.slice(separator + 1)
}

/**
 * Build `chatModel` (`<provider>:<model>`); reject if the provider or its package is unknown. A
 * Gemini model gets `googleApiKey`; other providers read their own credentials from the environment.
 */
export async function createChatModel(chatModel: string, googleApiKey: string | undefined): Promise<ChatModel> {
  const fields = chatModel.startsWith(`${GEMINI_PROVIDER}:`) ? { apiKey: googleApiKey } : {}
  // The configurable wrapper imports the integration package only at its first call: the
  // instance is built now, so that a missing package fails here.
  const model = await (await initChatModel(chatModel, fields))._getModelInstance()
  return { model, name: modelDisplayName(chatModel) }
}

export async function chatModelFactory(config: AppConfig): Promise<ChatModel> {
  if (config.get('FAKE_AI_MODELS', { infer: true })) {
    new Logger('ChatModel').warn('FAKE_AI_MODELS is on: questions get fake answers, for end-to-end tests')
    return { model: new FakeChatModel({}), name: FAKE_CHAT_MODEL_NAME }
  }
  return createChatModel(config.get('CHAT_MODEL', { infer: true }), config.get('GOOGLE_API_KEY', { infer: true }))
}

export const chatModelProvider: Provider = {
  provide: CHAT_MODEL,
  inject: [ConfigService],
  useFactory: chatModelFactory,
}
