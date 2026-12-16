/**
 * The events of `GET /api/conversations/{conversation_id}/events` (docs/architecture.md#streaming).
 * Each Server-Sent Event has a type (`event:`), a JSON body (`data:`) and an id
 * (`<run id>:<sequence number>`) that a reconnecting client sends back as `Last-Event-ID` to
 * replay the current run from there. One run sends, in order: `token` events with the Answer's
 * text, one `answer` event with its signals, `stored` once the Question and the Answer are
 * stored, then `completed`; or `error` at any point, which ends the run.
 */
import { ApiProperty } from '@nestjs/swagger'
import { AnswerInfo, ConversationSummary, StoredMessage } from '../../conversations/dto/conversation.dto.js'

export const CHAT_EVENT_TYPES = ['token', 'answer', 'stored', 'error', 'completed'] as const
export type ChatEventType = (typeof CHAT_EVENT_TYPES)[number]

/** A piece of the Answer's text, as the chat model writes it. */
export class TokenEvent {
  run_id!: string
  /** The id the Answer will be stored with. */
  message_id!: string
  text!: string
}

/** The Answer Status, the model and the Citations: sent once the whole Answer is written. */
export class AnswerEvent extends AnswerInfo {
  run_id!: string
}

/** The Question and the Answer are stored: the Conversation exists, with this title. */
export class StoredEvent {
  run_id!: string
  conversation!: ConversationSummary
  question!: StoredMessage
  answer!: StoredMessage
}

/** Why a run ended without an Answer; nothing was stored. */
export const RUN_ERROR_CODES = [
  'answer_failed',
  'answer_timeout',
  'ai_quota_exhausted',
  'conversation_deleted',
  'service_restarted',
] as const
export type RunErrorCode = (typeof RUN_ERROR_CODES)[number]

/** The run failed (FM-32, FM-54, FM-56, FM-61): the message is written for the user. */
export class ErrorEvent {
  run_id!: string
  @ApiProperty({ enum: RUN_ERROR_CODES, enumName: 'RunErrorCode' })
  code!: RunErrorCode
  message!: string
}

/** The run ended with its Answer stored. */
export class CompletedEvent {
  run_id!: string
}

/** Every event body, by event type. */
export interface ChatEventData {
  token: TokenEvent
  answer: AnswerEvent
  stored: StoredEvent
  error: ErrorEvent
  completed: CompletedEvent
}

/** One event of a Conversation's stream, before it is written as a Server-Sent Event. */
export type ChatEvent = {
  [Type in ChatEventType]: { id: string; type: Type; data: ChatEventData[Type] }
}[ChatEventType]

export const CHAT_EVENT_MODELS = [TokenEvent, AnswerEvent, StoredEvent, ErrorEvent, CompletedEvent]
