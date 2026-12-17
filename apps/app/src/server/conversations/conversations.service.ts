/**
 * Stored Conversations (docs/architecture.md#conversations): Questions answered by the RAG graph,
 * stored with their Answers and Citations in the `conversations`, `messages` and `citations`
 * tables. A deleted Conversation keeps only its row, as a tombstone
 * (docs/architecture.md#conversation-deletion).
 */
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { DataSource, type EntityManager } from 'typeorm'
import { Refusal } from '../common/api-error.js'
import type { AnswerStatus, MessageKind } from '../database/entities/message.entity.js'
import type { GraphAnswer } from '../rag/graph.js'
import type { Turn } from '../rag/prompts.js'
import type { Citation, ConversationSummary, StoredMessage } from './dto/conversation.dto.js'

/** Earlier turns that the rewrite step sees. */
export const HISTORY_TURNS = 3

/** Characters of the first Question kept as the Conversation's title. */
export const MAX_TITLE_LENGTH = 100

/** Conversations listed at most, the most recently active first. */
export const RECENT_CONVERSATIONS = 50

/**
 * Emitted, and awaited, once a Conversation being deleted is locked: its running answer must
 * stop before its messages are deleted (FM-61).
 */
export const CONVERSATION_DELETING = 'conversation.deleting'

/** Emitted once a Conversation's deletion is committed: its event streams end (FM-64). */
export const CONVERSATION_DELETED = 'conversation.deleted'

/** Orders a Question before the Answer stored in the same transaction (same `created_at`). */
const QUESTION_FIRST = `CASE WHEN kind = 'question' THEN 0 ELSE 1 END`

/** The first line of the Question, shortened to `MAX_TITLE_LENGTH` characters. */
export function conversationTitle(question: string): string {
  const [first = ''] = question.trim().split('\n', 1)
  const line = first.trim()
  return line.length <= MAX_TITLE_LENGTH ? line : `${line.slice(0, MAX_TITLE_LENGTH - 1)}…`
}

/** Pair each Question with the Answer that follows it; unanswered Questions are dropped. */
export function turns(messages: { kind: MessageKind; content: string }[]): Turn[] {
  const paired: Turn[] = []
  let question: string | null = null
  for (const message of messages) {
    if (message.kind === 'question') {
      question = message.content
    } else if (question !== null) {
      paired.push({ question, answer: message.content })
      question = null
    }
  }
  return paired
}

/** A Question and its Answer to store; the ids are those the run announced. */
export interface AnsweredQuestion {
  conversationId: string
  questionId: string
  answerId: string
  question: string
  answer: GraphAnswer
}

/** What storing a Question and its Answer gives back. */
export interface StoredAnswer {
  conversation: ConversationSummary
  question: StoredMessage
  answer: StoredMessage
}

interface ConversationRow {
  id: string
  title: string
  created_at: Date
  deleted_at: Date | null
}

interface MessageRow {
  id: string
  kind: MessageKind
  content: string
  /** `NULL` for a Question, which never reads it. */
  answer_status: AnswerStatus
  model_name: string | null
  created_at: Date
}

interface CitationRow extends Citation {
  message_id: string
}

function existing<Row extends ConversationRow>(rows: Row[]): Row {
  const [conversation] = rows
  if (conversation === undefined) {
    throw Refusal.conversationNotFound()
  }
  if (conversation.deleted_at !== null) {
    throw Refusal.conversationDeleted()
  }
  return conversation
}

function storedMessage(row: MessageRow, citations: Citation[]): StoredMessage {
  const answer =
    row.kind === 'answer'
      ? { message_id: row.id, status: row.answer_status, model_name: row.model_name, citations }
      : null
  return { id: row.id, kind: row.kind, content: row.content, created_at: row.created_at, answer }
}

/* v8 ignore next 2 -- @preserve: the metadata of an injected class is guarded by a typeof check that is always true */
@Injectable()
export class ConversationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  /** The Conversations with at least one stored message, the most recently active first. */
  recent(): Promise<ConversationSummary[]> {
    return this.dataSource.query(
      `SELECT c.id, c.title, c.created_at, max(m.created_at) AS updated_at
       FROM conversations c JOIN messages m ON m.conversation_id = c.id
       GROUP BY c.id
       ORDER BY updated_at DESC, c.id
       LIMIT $1`,
      [RECENT_CONVERSATIONS],
    )
  }

  /** The Conversation as the list shows it; active since its creation while it has no message. */
  async summary(conversationId: string): Promise<ConversationSummary> {
    const rows = await this.dataSource.query<(ConversationRow & { updated_at: Date | null })[]>(
      `SELECT id, title, created_at, deleted_at,
         (SELECT max(created_at) FROM messages WHERE conversation_id = $1) AS updated_at
       FROM conversations WHERE id = $1`,
      [conversationId],
    )
    const { id, title, created_at, updated_at } = existing(rows)
    return { id, title, created_at, updated_at: updated_at ?? created_at }
  }

  /** Every stored message of the Conversation, oldest first, with the Answers' Citations. */
  async transcript(conversationId: string): Promise<StoredMessage[]> {
    existing(await this.dataSource.query<ConversationRow[]>(`SELECT * FROM conversations WHERE id = $1`, [conversationId]))
    const messages = await this.dataSource.query<MessageRow[]>(
      `SELECT id, kind, content, answer_status, model_name, created_at FROM messages
       WHERE conversation_id = $1 ORDER BY created_at, ${QUESTION_FIRST}`,
      [conversationId],
    )
    const citations = await this.dataSource.query<CitationRow[]>(
      `SELECT ci.message_id, ci.marker, ci.chunk_id, ci.document_id, d.title, ci.heading_path, ci.excerpt,
         ci.document_deleted_at
       FROM citations ci JOIN messages m ON m.id = ci.message_id
       LEFT JOIN documents d ON d.id = ci.document_id
       WHERE m.conversation_id = $1 ORDER BY ci.marker`,
      [conversationId],
    )
    return messages.map((message) =>
      storedMessage(
        message,
        citations.filter((citation) => citation.message_id === message.id).map(({ message_id: _, ...citation }) => citation),
      ),
    )
  }

  /** Whether the Conversation was deleted; an unknown one was not. */
  async isDeleted(conversationId: string): Promise<boolean> {
    const rows = await this.dataSource.query<ConversationRow[]>(`SELECT deleted_at FROM conversations WHERE id = $1`, [
      conversationId,
    ])
    return rows.length > 0 && rows[0]?.deleted_at !== null
  }

  /**
   * Create the Conversation at its first Question, titled after it; refuse a Question in a
   * deleted Conversation, which is not created again (FM-63).
   */
  async open(conversationId: string, question: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`INSERT INTO conversations (id, title) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [
        conversationId,
        conversationTitle(question),
      ])
      const rows = await manager.query<ConversationRow[]>(
        `SELECT deleted_at FROM conversations WHERE id = $1 FOR KEY SHARE`,
        [conversationId],
      )
      if (rows[0]?.deleted_at !== null) {
        throw Refusal.questionInDeletedConversation()
      }
    })
  }

  /** The last `HISTORY_TURNS` turns of the Conversation, oldest first. */
  async history(conversationId: string): Promise<Turn[]> {
    const latest = await this.dataSource.query<MessageRow[]>(
      `SELECT kind, content FROM messages WHERE conversation_id = $1
       ORDER BY created_at DESC, ${QUESTION_FIRST} DESC LIMIT $2`,
      [conversationId, 2 * HISTORY_TURNS + 1],
    )
    return turns(latest.reverse()).slice(-HISTORY_TURNS)
  }

  /**
   * Store a Question with its Answer and Citations in one transaction. The Conversation is locked
   * against deletion until the commit, and so are the cited Documents: a Citation of a Document
   * deleted meanwhile is stored as a deleted-document Citation (FM-28). A Conversation deleted
   * meanwhile is refused with `conversation_deleted`.
   */
  save(answered: AnsweredQuestion): Promise<StoredAnswer> {
    return this.dataSource.transaction(async (manager) => {
      const conversation = existing(
        await manager.query<ConversationRow[]>(`SELECT * FROM conversations WHERE id = $1 FOR KEY SHARE`, [
          answered.conversationId,
        ]),
      )
      const { answer } = answered
      const [question, stored] = await manager.query<[MessageRow, MessageRow]>(
        `INSERT INTO messages (id, conversation_id, kind, content, answer_status, model_name)
         VALUES ($1, $3, 'question', $4, NULL, NULL), ($2, $3, 'answer', $5, $6, $7)
         RETURNING id, kind, content, answer_status, model_name, created_at`,
        [
          answered.questionId,
          answered.answerId,
          answered.conversationId,
          answered.question,
          answer.content,
          answer.status,
          answer.model_name,
        ],
      )
      const citations = await this.storeCitations(manager, answered.answerId, answer)
      const updated_at = stored.created_at
      return {
        conversation: { id: conversation.id, title: conversation.title, created_at: conversation.created_at, updated_at },
        question: storedMessage(question, []),
        answer: storedMessage(stored, citations),
      }
    })
  }

  private async storeCitations(manager: EntityManager, messageId: string, answer: GraphAnswer): Promise<Citation[]> {
    const cited = [...new Set(answer.citations.map(({ chunk }) => chunk.document_id))]
    const kept = new Set(
      (
        await manager.query<{ id: string }[]>(`SELECT id FROM documents WHERE id = ANY($1::uuid[]) FOR KEY SHARE`, [
          cited,
        ])
      ).map(({ id }) => id),
    )
    const citations: Citation[] = []
    for (const { marker, chunk } of answer.citations) {
      const document = kept.has(chunk.document_id) ? chunk : null
      const [row] = await manager.query<{ document_deleted_at: Date | null }[]>(
        `INSERT INTO citations (id, message_id, marker, document_id, chunk_id, excerpt, heading_path, document_deleted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $4::uuid IS NULL THEN now() END)
         RETURNING document_deleted_at`,
        [
          randomUUID(),
          messageId,
          marker,
          document?.document_id ?? null,
          chunk.chunk_id,
          document?.content ?? null,
          document?.heading_path ?? null,
        ],
      )
      citations.push({
        marker,
        chunk_id: chunk.chunk_id,
        document_id: document?.document_id ?? null,
        title: document?.title ?? null,
        heading_path: document?.heading_path ?? null,
        excerpt: document?.content ?? null,
        document_deleted_at: row?.document_deleted_at ?? null,
      })
    }
    return citations
  }

  /**
   * Delete a Conversation's messages and their Citations in one transaction, keeping its row as a
   * tombstone. The Conversation is locked first, so no Answer is stored meanwhile; its running
   * answer is stopped before anything is deleted (FM-61), and its event streams end once the
   * deletion is committed (FM-64). Refused with `conversation_not_found` or, once deleted,
   * `conversation_deleted` (FM-62).
   */
  async delete(conversationId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      existing(await manager.query<ConversationRow[]>(`SELECT * FROM conversations WHERE id = $1 FOR UPDATE`, [conversationId]))
      await this.events.emitAsync(CONVERSATION_DELETING, conversationId)
      await manager.query(`DELETE FROM messages WHERE conversation_id = $1`, [conversationId])
      await manager.query(`UPDATE conversations SET title = '', deleted_at = now() WHERE id = $1`, [conversationId])
    })
    this.events.emit(CONVERSATION_DELETED, conversationId)
  }
}
