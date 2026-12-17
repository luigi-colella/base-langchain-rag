/**
 * The API contract (docs/architecture.md#shared-api-types): the bodies, path parameters and
 * Server-Sent Events of `/api`, shared by the server and the client. Types only: nothing here
 * runs or imports, so the client bundle gets no server code. Field names are snake_case.
 *
 * Timestamps are `Date` on the server; the client reads them through `Serialized`.
 */

/** A value as the client receives it: JSON writes every `Date` as its ISO 8601 string. */
export type Serialized<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Serialized<Item>[]
    : T extends object
      ? { [Key in keyof T]: Serialized<T[Key]> }
      : T

/** The path parameters of the routes; each one must be a UUID, else `invalid_argument`. */
export type PathParam = 'document_id' | 'chunk_id' | 'pending_upload_id' | 'conversation_id'

// Refusals

/** The Document that caused a refusal. */
export interface ExistingDocument {
  id: string
  title: string
  uploaded_at: Date
}

/** The body of every refusal: a machine-readable `code` and a message for the user. */
export interface ErrorBody {
  code: string
  message: string
  /** The other Document, for `duplicate` and `name_conflict`. */
  document?: ExistingDocument | null
}

// Documents (docs/architecture.md#documents-api)

/** Where a Document is in its life (glossary: Document Status). */
export type DocumentStatus = 'pending' | 'processing' | 'indexed' | 'failed'

/** A Document as the Documents page lists it. */
export interface DocumentSummary {
  id: string
  file_name: string
  title: string
  status: DocumentStatus
  failure_reason: string | null
  size_bytes: number
  created_at: Date
  status_changed_at: Date
  /** Whether Retry is offered: the Document failed, or is stuck in ingestion. */
  retryable: boolean
}

/** A Document with its text, its front matter and the number of Answers citing it. */
export interface DocumentDetails extends DocumentSummary {
  content: string
  front_matter: Record<string, unknown> | null
  citing_answers: number
}

/**
 * Where a cited Chunk lies in its Document's text, to highlight it. `start` and `end` count
 * Unicode code points of `content`: the passage is `content[start:end]`.
 */
export interface Passage {
  chunk_id: string
  heading_path: string
  start: number
  end: number
}

/** The form fields of an upload, besides the Markdown `file` of at most 5 MB. */
export interface UploadDocumentForm {
  /**
   * Keep the new file next to an existing Document with the same name, instead of being refused
   * with `name_conflict`.
   */
  keep_both?: boolean
}

/** A `<script>` element that confirming removes. */
export interface ScriptElement {
  start_line: number
  end_line: number
  closed: boolean
}

/** An upload waiting for the user to confirm the removal of its `<script>` elements (answered with 202). */
export interface PendingUpload {
  id: string
  file_name: string
  expires_at: Date
  replaces_document_id: string | null
  scripts: ScriptElement[]
  message: string
}

/** The Documents queued again by Retry all failed. */
export interface RetriedDocuments {
  document_ids: string[]
}

// Conversations (docs/architecture.md#conversations)

/** A Conversation as the conversation list shows it. */
export interface ConversationSummary {
  id: string
  title: string
  created_at: Date
  /** When its latest message was stored. */
  updated_at: Date
}

export type MessageKind = 'question' | 'answer'

/** The reliability signal of an Answer (docs/architecture.md#answer-status). */
export type AnswerStatus = 'supported' | 'unsupported' | 'not_found'

/** A `[n]` marker of an Answer; the Document's fields are `null` once it is deleted. */
export interface Citation {
  marker: number
  chunk_id: string | null
  document_id: string | null
  title: string | null
  heading_path: string | null
  excerpt: string | null
  /** Set once the cited Document is deleted (FM-29). */
  document_deleted_at: Date | null
}

/** The reliability signals of an Answer. */
export interface AnswerInfo {
  /** The id of the Answer's message. */
  message_id: string
  status: AnswerStatus
  /** The chat model that wrote the Answer; `null` when no Chunk passed the retrieval cutoff. */
  model_name: string | null
  citations: Citation[]
}

/** A stored Question or Answer. */
export interface StoredMessage {
  id: string
  kind: MessageKind
  content: string
  created_at: Date
  /** The Answer's signals; `null` for a Question. */
  answer: AnswerInfo | null
}

/** The Question being answered, not stored yet. */
export interface ActiveRun {
  run_id: string
  /** The id the Question will be stored with. */
  question_id: string
  /** The id the Answer will be stored with. */
  answer_id: string
  question: string
  started_at: Date
}

/** What a reloaded Conversation shows: its stored messages, and the Question being answered. */
export interface ConversationMessages {
  messages: StoredMessage[]
  /** Follow `GET /api/conversations/{conversation_id}/events` while it is not `null`. */
  active_run: ActiveRun | null
}

// Questions and their events (docs/architecture.md#streaming)

/** A Question to answer in a Conversation; the first one creates the Conversation. */
export interface QuestionRequest {
  /** At most 2,000 characters, without the surrounding whitespace (FM-53). */
  question: string
}

/** The Question is being answered (answered with 202): follow the Conversation's events. */
export interface AcceptedQuestion {
  run_id: string
  /** The id the Question will be stored with. */
  question_id: string
  /** The id the Answer will be stored with, as in the `token` and `answer` events. */
  answer_id: string
}

/** A piece of the Answer's text, as the chat model writes it. */
export interface TokenEvent {
  run_id: string
  /** The id the Answer will be stored with. */
  message_id: string
  text: string
}

/** The Answer Status, the model and the Citations: sent once the whole Answer is written. */
export interface AnswerEvent extends AnswerInfo {
  run_id: string
}

/** The Question and the Answer are stored: the Conversation exists, with this title. */
export interface StoredEvent {
  run_id: string
  conversation: ConversationSummary
  question: StoredMessage
  answer: StoredMessage
}

/** Why a run ended without an Answer; nothing was stored. */
export type RunErrorCode =
  | 'answer_failed'
  | 'answer_timeout'
  | 'ai_quota_exhausted'
  | 'conversation_deleted'
  | 'service_restarted'

/** The run failed (FM-32, FM-54, FM-56, FM-61): the message is written for the user. */
export interface ErrorEvent {
  run_id: string
  code: RunErrorCode
  message: string
}

/** The run ended with its Answer stored. */
export interface CompletedEvent {
  run_id: string
}

/**
 * The body (`data:`) of every event of `GET /api/conversations/{conversation_id}/events`, by
 * event type (`event:`). One run sends, in order: `token` events with the Answer's text, one
 * `answer` event with its signals, `stored` once the Question and the Answer are stored, then
 * `completed`; or `error` at any point, which ends the run.
 */
export interface ChatEventData {
  token: TokenEvent
  answer: AnswerEvent
  stored: StoredEvent
  error: ErrorEvent
  completed: CompletedEvent
}

export type ChatEventType = keyof ChatEventData

/**
 * One event of a Conversation's stream. Its id (`<run id>:<sequence number>`) is what a
 * reconnecting client sends back as `Last-Event-ID` to replay the current run from there.
 */
export type ChatEvent = {
  [Type in ChatEventType]: { id: string; type: Type; data: ChatEventData[Type] }
}[ChatEventType]
