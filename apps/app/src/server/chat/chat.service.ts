/**
 * Answers Questions (docs/architecture.md#streaming): one run at a time per Conversation, kept in
 * memory with the events of the Conversation's latest run for reconnecting clients. A run streams
 * the RAG graph's Answer as `token` events, then its `answer` event; once the Question and the
 * Answer are stored, `stored` and `completed`. Any failure ends the run with an `error` event and
 * stores nothing.
 */
import { randomUUID } from 'node:crypto'
import type { BaseMessage } from '@langchain/core/messages'
import { Inject, Injectable, Logger, type OnApplicationShutdown, Optional } from '@nestjs/common'
import { OnEvent } from '@nestjs/event-emitter'
import { Observable, Subject } from 'rxjs'
import { ApiError, Refusal } from '../common/api-error.js'
import {
  CONVERSATION_DELETED,
  CONVERSATION_DELETING,
  ConversationsService,
} from '../conversations/conversations.service.js'
import type { Citation, ConversationMessages } from '../conversations/dto/conversation.dto.js'
import type { AnswerStreamEvent, GraphAnswer, RagGraph } from '../rag/graph.js'
import { isQuotaExhausted } from '../rag/quota.js'
import { RAG_GRAPH } from '../rag/rag.module.js'
import type { ChatEvent, ChatEventData, ChatEventType, RunErrorCode } from './dto/chat-event.dto.js'
import type { AcceptedQuestion } from './dto/question.dto.js'

/** Time an Answer may take before its run fails (FM-54). */
export const RUN_TIMEOUT_MS = 180_000

/** Overrides `RUN_TIMEOUT_MS` (tests). */
export const RUN_TIMEOUT = Symbol('RUN_TIMEOUT')

/** What the user reads when a run fails, by error code. */
export const RUN_ERROR_MESSAGES: Record<RunErrorCode, string> = {
  answer_failed: 'The question could not be answered. Please try again.',
  answer_timeout: 'The answer took too long. Please ask again.',
  ai_quota_exhausted: 'The AI service quota is exhausted, try again later',
  conversation_deleted: 'This conversation was deleted.',
  service_restarted: 'The service restarted before the answer was complete. Please ask again.',
}

/** Why a run was stopped: the reason its `AbortController` is aborted with. */
export class RunStopped extends Error {
  constructor(readonly code: RunErrorCode) {
    super(RUN_ERROR_MESSAGES[code])
  }
}

/** The error code of a run that failed with `error`. */
export function failureCode(error: unknown): RunErrorCode {
  if (error instanceof RunStopped) {
    return error.code
  }
  if (error instanceof ApiError && error.code === 'conversation_deleted') {
    return 'conversation_deleted'
  }
  return isQuotaExhausted(error) ? 'ai_quota_exhausted' : 'answer_failed'
}

interface Deferred {
  promise: Promise<void>
  resolve: () => void
}

function deferred(): Deferred {
  const resolvers: Partial<Deferred> = {}
  resolvers.promise = new Promise<void>((resolve) => {
    resolvers.resolve = resolve
  })
  return resolvers as Deferred
}

/** A run answering one Question, with its events so far. */
interface Run {
  id: string
  conversationId: string
  questionId: string
  answerId: string
  question: string
  startedAt: Date
  controller: AbortController
  events: ChatEvent[]
  /** Set once the run answers, after the Conversation was opened. */
  started: boolean
  /** Set once the run ended, with or without an Answer. */
  done: boolean
  /** Settles once the graph stopped: storing may still be left. */
  answered: Deferred
  /** Settles once the run ended. */
  finished: Deferred
}

function citation({ marker, chunk }: GraphAnswer['citations'][number]): Citation {
  return {
    marker,
    chunk_id: chunk.chunk_id,
    document_id: chunk.document_id,
    title: chunk.title,
    heading_path: chunk.heading_path,
    excerpt: chunk.content,
    document_deleted_at: null,
  }
}

type GraphChunk = ['messages', [BaseMessage, Record<string, unknown>]] | ['custom', AnswerStreamEvent]

@Injectable()
export class ChatService implements OnApplicationShutdown {
  private readonly logger = new Logger(ChatService.name)
  /** The latest run of each Conversation, running or ended. */
  private readonly runs = new Map<string, Run>()
  /** The live events of each followed Conversation. */
  private readonly streams = new Map<string, Subject<ChatEvent>>()
  /** Conversations deleted while this process runs: their streams end at once. */
  private readonly deleted = new Set<string>()
  private readonly timeoutMs: number

  constructor(
    private readonly conversations: ConversationsService,
    @Inject(RAG_GRAPH) private readonly graph: RagGraph,
    @Optional() @Inject(RUN_TIMEOUT) timeoutMs?: number,
  ) {
    this.timeoutMs = timeoutMs ?? RUN_TIMEOUT_MS
  }

  /**
   * Start answering a Question; the first one creates the Conversation. Refused while another
   * Question of the Conversation is answered (FM-55), and in a deleted Conversation (FM-63).
   */
  async ask(conversationId: string, question: string): Promise<AcceptedQuestion> {
    const previous = this.runs.get(conversationId)
    if (previous !== undefined && !previous.done) {
      throw Refusal.answerInProgress()
    }
    const run: Run = {
      id: randomUUID(),
      conversationId,
      questionId: randomUUID(),
      answerId: randomUUID(),
      question,
      startedAt: new Date(),
      controller: new AbortController(),
      events: [],
      started: false,
      done: false,
      answered: deferred(),
      finished: deferred(),
    }
    // Reserved before the first await: a second Question is refused meanwhile.
    this.runs.set(conversationId, run)
    try {
      await this.conversations.open(conversationId, question)
    } catch (error) {
      run.done = true
      run.finished.resolve()
      if (previous === undefined) {
        this.runs.delete(conversationId)
      } else {
        this.runs.set(conversationId, previous)
      }
      throw error
    }
    void this.execute(run)
    return { run_id: run.id, question_id: run.questionId, answer_id: run.answerId }
  }

  /** The stored messages of a Conversation, and the Question being answered. */
  async messages(conversationId: string): Promise<ConversationMessages> {
    const messages = await this.conversations.transcript(conversationId)
    const run = this.runs.get(conversationId)
    const active_run =
      run === undefined || run.done
        ? null
        : {
            run_id: run.id,
            question_id: run.questionId,
            answer_id: run.answerId,
            question: run.question,
            started_at: run.startedAt,
          }
    return { messages, active_run }
  }

  /**
   * The Conversation's events: those of its latest run after `lastEventId` (all of them when it
   * names no event of that run), then the new ones, until the client leaves or the Conversation is
   * deleted (FM-33, FM-64). A Conversation that does not exist yet streams its first run.
   */
  async events(conversationId: string, lastEventId: string | undefined): Promise<Observable<ChatEvent>> {
    if (await this.conversations.isDeleted(conversationId)) {
      throw Refusal.conversationDeleted()
    }
    return new Observable<ChatEvent>((subscriber) => {
      if (this.deleted.has(conversationId)) {
        subscriber.complete()
        return undefined
      }
      // The replay and the subscription happen in the same tick: nothing is missed or sent twice.
      for (const event of this.replay(conversationId, lastEventId)) {
        subscriber.next(event)
      }
      let stream = this.streams.get(conversationId)
      if (stream === undefined) {
        stream = new Subject<ChatEvent>()
        this.streams.set(conversationId, stream)
      }
      const live = stream
      const subscription = live.subscribe(subscriber)
      return () => {
        subscription.unsubscribe()
        if (!live.observed && this.streams.get(conversationId) === live) {
          this.streams.delete(conversationId)
        }
      }
    })
  }

  private replay(conversationId: string, lastEventId: string | undefined): ChatEvent[] {
    const run = this.runs.get(conversationId)
    if (run === undefined) {
      return []
    }
    const [runId, seq] = (lastEventId ?? '').split(':')
    const after = Number(seq)
    return runId === run.id && Number.isInteger(after) ? run.events.slice(after + 1) : [...run.events]
  }

  private publish<Type extends ChatEventType>(run: Run, type: Type, data: Omit<ChatEventData[Type], 'run_id'>): void {
    const event = { id: `${run.id}:${String(run.events.length)}`, type, data: { run_id: run.id, ...data } } as ChatEvent
    run.events.push(event)
    this.streams.get(run.conversationId)?.next(event)
  }

  private async execute(run: Run): Promise<void> {
    run.started = true
    const { controller } = run
    const timer = setTimeout(() => {
      controller.abort(new RunStopped('answer_timeout'))
    }, this.timeoutMs)
    try {
      const answer = await this.answer(run).finally(run.answered.resolve)
      const stored = await this.conversations.save({
        conversationId: run.conversationId,
        questionId: run.questionId,
        answerId: run.answerId,
        question: run.question,
        answer,
      })
      this.publish(run, 'stored', stored)
      this.publish(run, 'completed', {})
    } catch (error) {
      const code = failureCode(controller.signal.aborted ? controller.signal.reason : error)
      if (code === 'answer_failed') {
        this.logger.error(error, { run_id: run.id })
      }
      this.publish(run, 'error', { code, message: RUN_ERROR_MESSAGES[code] })
    } finally {
      clearTimeout(timer)
      run.done = true
      run.finished.resolve()
    }
  }

  /** Run the graph, publishing the Answer's tokens, then its `answer` event; return the Answer. */
  private async answer(run: Run): Promise<GraphAnswer> {
    run.controller.signal.throwIfAborted()
    const history = await this.conversations.history(run.conversationId)
    const stream = await this.graph.stream(
      { question: run.question, history },
      {
        streamMode: ['messages', 'custom'],
        signal: run.controller.signal,
        // LangSmith groups the traces of one Conversation by `thread_id` (docs/architecture.md#evaluations).
        metadata: { thread_id: run.conversationId, question_id: run.questionId, answer_id: run.answerId },
      },
    )
    let answer: GraphAnswer | undefined
    let streamed = false
    for await (const [mode, chunk] of stream as AsyncIterable<GraphChunk>) {
      if (mode === 'custom') {
        answer = chunk.answer
      } else if (chunk[0].text !== '') {
        streamed = true
        this.publish(run, 'token', { message_id: run.answerId, text: chunk[0].text })
      }
    }
    if (answer === undefined) {
      throw new Error('the graph ended without an answer')
    }
    if (!streamed) {
      // An Abstention that no model wrote is sent whole.
      this.publish(run, 'token', { message_id: run.answerId, text: answer.content })
    }
    this.publish(run, 'answer', {
      message_id: run.answerId,
      status: answer.status,
      model_name: answer.model_name,
      citations: answer.citations.map(citation),
    })
    return answer
  }

  /**
   * Stop the Conversation's running answer, which fails with "This conversation was deleted."
   * (FM-61). Its graph is awaited, not its storing, which waits for the deletion's lock and then
   * finds the Conversation deleted.
   */
  @OnEvent(CONVERSATION_DELETING)
  async stopRun(conversationId: string): Promise<void> {
    const run = this.runs.get(conversationId)
    if (run === undefined || run.done) {
      return
    }
    run.controller.abort(new RunStopped('conversation_deleted'))
    if (run.started) {
      await run.answered.promise
    }
  }

  /**
   * End the deleted Conversation's event streams (FM-64), once its stopped run has sent its error:
   * a run storing its Answer finds the Conversation deleted once the deletion commits.
   */
  @OnEvent(CONVERSATION_DELETED)
  async endStreams(conversationId: string): Promise<void> {
    this.deleted.add(conversationId)
    await this.runs.get(conversationId)?.finished.promise
    this.runs.delete(conversationId)
    this.streams.get(conversationId)?.complete()
    this.streams.delete(conversationId)
  }

  /**
   * Fail the running answers with "The service restarted before the answer was complete." and
   * end every event stream (FM-56).
   */
  async onApplicationShutdown(): Promise<void> {
    const running = [...this.runs.values()].filter((run) => !run.done)
    for (const run of running) {
      run.controller.abort(new RunStopped('service_restarted'))
    }
    await Promise.all(running.filter((run) => run.started).map((run) => run.finished.promise))
    for (const stream of this.streams.values()) {
      stream.complete()
    }
    this.streams.clear()
  }
}
