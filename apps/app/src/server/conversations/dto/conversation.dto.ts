import { ApiProperty } from '@nestjs/swagger'
import {
  ANSWER_STATUSES,
  type AnswerStatus,
  MESSAGE_KINDS,
  type MessageKind,
} from '../../database/entities/message.entity.js'

/** A Conversation as the conversation list shows it. */
export class ConversationSummary {
  id!: string
  title!: string
  created_at!: Date
  /** When its latest message was stored. */
  updated_at!: Date
}

/** A `[n]` marker of an Answer; the Document's fields are `null` once it is deleted. */
export class Citation {
  marker!: number
  chunk_id!: string | null
  document_id!: string | null
  title!: string | null
  heading_path!: string | null
  excerpt!: string | null
  /** Set once the cited Document is deleted (FM-29). */
  document_deleted_at!: Date | null
}

/** The reliability signals of an Answer (docs/architecture.md#answer-status). */
export class AnswerInfo {
  /** The id of the Answer's message. */
  message_id!: string
  @ApiProperty({ enum: ANSWER_STATUSES, enumName: 'AnswerStatus' })
  status!: AnswerStatus
  /** The chat model that wrote the Answer; `null` when no Chunk passed the retrieval cutoff. */
  model_name!: string | null
  citations!: Citation[]
}

/** A stored Question or Answer. */
export class StoredMessage {
  id!: string
  @ApiProperty({ enum: MESSAGE_KINDS, enumName: 'MessageKind' })
  kind!: MessageKind
  content!: string
  created_at!: Date
  /** The Answer's signals; `null` for a Question. */
  answer!: AnswerInfo | null
}

/** The Question being answered, not stored yet. */
export class ActiveRun {
  run_id!: string
  /** The id the Question will be stored with. */
  question_id!: string
  /** The id the Answer will be stored with. */
  answer_id!: string
  question!: string
  started_at!: Date
}

/** What a reloaded Conversation shows: its stored messages, and the Question being answered. */
export class ConversationMessages {
  messages!: StoredMessage[]
  /** Follow `GET /api/conversations/{conversation_id}/events` while it is not `null`. */
  active_run!: ActiveRun | null
}
