/**
 * A `ChatService` wired as in the app, with `@nestjs/event-emitter`, over an in-memory stand-in
 * for the Conversations tables.
 */
import { Injectable } from '@nestjs/common'
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter'
import { Test } from '@nestjs/testing'
import { firstValueFrom, type Observable, takeWhile, toArray } from 'rxjs'
import { Refusal } from '../../src/server/common/api-error.js'
import { ChatService, RUN_TIMEOUT } from '../../src/server/chat/chat.service.js'
import type { ChatEvent } from '../../src/shared/api.js'
import {
  type AnsweredQuestion,
  CONVERSATION_DELETED,
  CONVERSATION_DELETING,
  ConversationsService,
  conversationTitle,
  type StoredAnswer,
  turns,
} from '../../src/server/conversations/conversations.service.js'
import type { StoredMessage } from '../../src/shared/api.js'
import type { RagGraph } from '../../src/server/rag/graph.js'
import type { Turn } from '../../src/server/rag/prompts.js'
import { DataSource } from 'typeorm'
import { RAG_GRAPH } from '../../src/server/rag/rag.module.js'

export const CONVERSATION_ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'

interface Conversation {
  title: string
  created_at: Date
  deleted_at: Date | null
  messages: StoredMessage[]
}

/** The Conversations tables in memory, with the same refusals and events as the real service. */
@Injectable()
export class InMemoryConversations {
  readonly conversations = new Map<string, Conversation>()
  /** Called by `save` before it stores anything: a test can make it wait or fail. */
  beforeSave: () => Promise<void> = () => Promise.resolve()

  constructor(private readonly events: EventEmitter2) {}

  private existing(conversationId: string): Conversation {
    const conversation = this.conversations.get(conversationId)
    if (conversation === undefined) {
      throw Refusal.conversationNotFound()
    }
    if (conversation.deleted_at !== null) {
      throw Refusal.conversationDeleted()
    }
    return conversation
  }

  open(conversationId: string, question: string): Promise<void> {
    const conversation = this.conversations.get(conversationId) ?? {
      title: conversationTitle(question),
      created_at: new Date(),
      deleted_at: null,
      messages: [],
    }
    this.conversations.set(conversationId, conversation)
    if (conversation.deleted_at !== null) {
      return Promise.reject(Refusal.questionInDeletedConversation())
    }
    return Promise.resolve()
  }

  history(conversationId: string): Promise<Turn[]> {
    return Promise.resolve(turns(this.conversations.get(conversationId)?.messages ?? []).slice(-3))
  }

  isDeleted(conversationId: string): Promise<boolean> {
    return Promise.resolve(this.conversations.get(conversationId)?.deleted_at != null)
  }

  transcript(conversationId: string): Promise<StoredMessage[]> {
    try {
      return Promise.resolve(this.existing(conversationId).messages)
    } catch (error) {
      return Promise.reject(error as Error)
    }
  }

  async save(answered: AnsweredQuestion): Promise<StoredAnswer> {
    await this.beforeSave()
    const conversation = this.existing(answered.conversationId)
    const created_at = new Date()
    const question: StoredMessage = {
      id: answered.questionId,
      kind: 'question',
      content: answered.question,
      created_at,
      answer: null,
    }
    const { answer } = answered
    const stored: StoredMessage = {
      id: answered.answerId,
      kind: 'answer',
      content: answer.content,
      created_at,
      answer: {
        message_id: answered.answerId,
        status: answer.status,
        model_name: answer.model_name,
        citations: answer.citations.map(({ marker, chunk }) => ({
          marker,
          chunk_id: chunk.chunk_id,
          document_id: chunk.document_id,
          title: chunk.title,
          heading_path: chunk.heading_path,
          excerpt: chunk.content,
          document_deleted_at: null,
        })),
      },
    }
    conversation.messages.push(question, stored)
    const summary = {
      id: answered.conversationId,
      title: conversation.title,
      created_at: conversation.created_at,
      updated_at: created_at,
    }
    return { conversation: summary, question, answer: stored }
  }

  async delete(conversationId: string): Promise<void> {
    const conversation = this.existing(conversationId)
    await this.events.emitAsync(CONVERSATION_DELETING, conversationId)
    conversation.messages = []
    conversation.title = ''
    conversation.deleted_at = new Date()
    this.events.emit(CONVERSATION_DELETED, conversationId)
  }
}

export interface HarnessOptions {
  timeoutMs?: number
  /** Store with the real `ConversationsService` over this `DataSource`, instead of in memory. */
  dataSource?: DataSource
}

export function harnessModule(graph: RagGraph, { timeoutMs, dataSource }: HarnessOptions = {}) {
  return {
    imports: [EventEmitterModule.forRoot()],
    providers: [
      ChatService,
      InMemoryConversations,
      dataSource === undefined
        ? { provide: ConversationsService, useExisting: InMemoryConversations }
        : ConversationsService,
      { provide: DataSource, useValue: dataSource ?? null },
      { provide: RAG_GRAPH, useValue: graph },
      ...(timeoutMs === undefined ? [] : [{ provide: RUN_TIMEOUT, useValue: timeoutMs }]),
    ],
  }
}

export async function chatHarness(graph: RagGraph, options: HarnessOptions = {}) {
  const moduleRef = await Test.createTestingModule(harnessModule(graph, options)).compile()
  moduleRef.useLogger(false)
  await moduleRef.init()
  return {
    moduleRef,
    chat: moduleRef.get(ChatService),
    conversations: moduleRef.get(InMemoryConversations),
  }
}

export type ChatHarness = Awaited<ReturnType<typeof chatHarness>>

/**
 * Make `open` wait until the returned function is called: a Question is then accepted but not
 * answering yet.
 */
export function holdOpen(conversations: InMemoryConversations): () => void {
  let release: () => void = () => undefined
  const released = new Promise<void>((resolve) => (release = resolve))
  const original = conversations.open.bind(conversations)
  conversations.open = async (id, question) => {
    await released
    return original(id, question)
  }
  return release
}

/** Every event of the stream up to the end of a run (`completed` or `error`), included. */
export function untilRunEnds(events: Observable<ChatEvent>): Promise<ChatEvent[]> {
  return firstValueFrom(
    events.pipe(
      takeWhile((event) => event.type !== 'completed' && event.type !== 'error', true),
      toArray(),
    ),
  )
}

/** Every event of the stream until the server ends it. */
export function untilStreamEnds(events: Observable<ChatEvent>): Promise<ChatEvent[]> {
  return firstValueFrom(events.pipe(toArray()))
}

/** The answer's text, as its `token` events stream it. */
export function streamedText(events: ChatEvent[]): string {
  return events.map((event) => (event.type === 'token' ? event.data.text : '')).join('')
}
