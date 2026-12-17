import type { AnswerInfo, AnswerStatus, ChatEvents, Citation, StoredMessage } from '../../src/client/api/client.ts'

/**
 * An in-memory server for the chat routes of the api (docs/architecture.md#streaming): Questions,
 * the stored messages with the Question being answered, and the Conversation's Server-Sent Events
 * after `Last-Event-ID`. A run answers with the next scripted outcome, streaming the Answer word by
 * word, like the api does.
 */

/** What the next run does: answer, or fail with a message for the user. */
export type Outcome =
  | {
      kind: 'answer'
      text: string
      status?: AnswerStatus
      modelName?: string | null
      citations?: Citation[]
    }
  | { kind: 'fail'; error: string }

type ChatEvent = { [Type in keyof ChatEvents]: { id: string; type: Type; data: ChatEvents[Type] } }[keyof ChatEvents]

interface Run {
  runId: string
  questionId: string
  answerId: string
  question: string
  startedAt: string
}

interface Conversation {
  id: string
  /** Whether a Question was asked: the first one creates the Conversation. */
  exists: boolean
  /** Whether it was deleted: only its id is left (docs/architecture.md#conversation-deletion). */
  deleted: boolean
  messages: StoredMessage[]
  run: Run | null
  /** The events of the latest run. */
  events: ChatEvent[]
  createdAt: string
  readonly listeners: Set<() => void>
  /** Close the Conversation's open event streams. */
  readonly closers: Set<() => void>
}

export const DELETED_MESSAGE = 'This conversation was deleted.'

const CREATED_AT = '2026-12-06T09:00:00Z'

let ids = 0

function newId(): string {
  ids += 1
  return `10000000-0000-4000-8000-${String(ids).padStart(12, '0')}`
}

export function aCitation(overrides: Partial<Citation> = {}): Citation {
  return {
    marker: 1,
    chunk_id: newId(),
    document_id: newId(),
    title: 'Employee handbook',
    heading_path: 'Handbook › Hours',
    excerpt: 'The Lisbon office opens at nine.',
    document_deleted_at: null,
    ...overrides,
  }
}

/** A Citation of a Document deleted after the Answer was written. */
export function aDeletedCitation(overrides: Partial<Citation> = {}): Citation {
  return aCitation({
    document_id: null,
    title: null,
    heading_path: null,
    excerpt: null,
    document_deleted_at: '2026-12-06T10:00:00Z',
    ...overrides,
  })
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function refused(status: number, code: string, message: string): Response {
  return json({ code, message, document: null }, status)
}

const NOT_FOUND = () => refused(404, 'conversation_not_found', 'This conversation does not exist. It may have been deleted.')
const DELETED = () => refused(404, 'conversation_deleted', DELETED_MESSAGE)

function sse(event: ChatEvent): string {
  return `event: ${event.type}\nid: ${event.id}\ndata: ${JSON.stringify(event.data)}\n\n`
}

export class FakeChat {
  readonly conversations = new Map<string, Conversation>()
  private readonly outcomes: Outcome[] = []
  private refusal: { status: number; code: string; message: string } | null = null
  private gate: Promise<void> | null = null
  private gateStage: 'before-text' | 'before-signals' = 'before-text'
  private release: (() => void) | null = null
  readonly asked: string[] = []
  /** The `Last-Event-ID` of every request for a Conversation's events, `null` without one. */
  readonly lastEventIds: (string | null)[] = []

  /** The next runs' outcomes, in order; a run without one answers "It opens at nine [1]." */
  answerWith(...outcomes: Outcome[]): void {
    this.outcomes.push(...outcomes)
  }

  /** Refuse the next Question. */
  refuseNext(status: number, code: string, message: string): void {
    this.refusal = { status, code, message }
  }

  /** Stop the next runs before their Answer streams (or before its signals), until `resume()`. */
  hold(stage: 'before-text' | 'before-signals' = 'before-text'): void {
    this.gateStage = stage
    this.gate = new Promise((resolve) => {
      this.release = resolve
    })
  }

  resume(): void {
    this.release?.()
    this.gate = null
  }

  /** A Conversation with answered Questions, as if asked earlier. */
  seed(conversationId: string, turns: { question: string; answer: string; info?: Partial<AnswerInfo> }[]): void {
    const conversation = this.conversation(conversationId)
    conversation.exists = true
    for (const turn of turns) {
      const answerId = newId()
      conversation.messages.push(
        { id: newId(), kind: 'question', content: turn.question, created_at: CREATED_AT, answer: null },
        {
          id: answerId,
          kind: 'answer',
          content: turn.answer,
          created_at: CREATED_AT,
          answer: { message_id: answerId, status: 'supported', model_name: 'fake-model', citations: [], ...turn.info },
        },
      )
    }
  }

  /** Answer a request to a chat route, or `null` when the path is not one. */
  async handle(request: Request, path: string): Promise<Response | null> {
    const match = /^\/api\/conversations\/([^/]+)\/(questions|messages|events)$/.exec(path)
    if (match === null) {
      return null
    }
    const [, conversationId = '', route] = match
    const conversation = this.conversation(conversationId)
    if (route === 'questions') {
      return this.ask(conversation, ((await request.json()) as { question: string }).question)
    }
    if (conversation.deleted) {
      return DELETED()
    }
    if (route === 'events') {
      const lastEventId = request.headers.get('last-event-id')
      this.lastEventIds.push(lastEventId)
      const [, seq] = (lastEventId ?? '').split(':')
      return this.stream(conversation, seq === undefined ? 0 : Number(seq) + 1, request.signal)
    }
    if (!conversation.exists) {
      return NOT_FOUND()
    }
    const { run } = conversation
    return json({
      messages: conversation.messages,
      active_run:
        run === null
          ? null
          : {
              run_id: run.runId,
              question_id: run.questionId,
              answer_id: run.answerId,
              question: run.question,
              started_at: run.startedAt,
            },
    })
  }

  /** `GET /conversations/{id}`: the Conversation titled after its first Question, or `title`. */
  summary(conversationId: string, title?: string): Response {
    const conversation = this.conversation(conversationId)
    if (conversation.deleted) {
      return DELETED()
    }
    if (!conversation.exists && title === undefined) {
      return NOT_FOUND()
    }
    const firstQuestion = conversation.messages[0]?.content ?? conversation.run?.question ?? ''
    return json({
      id: conversationId,
      title: title ?? firstQuestion,
      created_at: conversation.createdAt,
      updated_at: conversation.createdAt,
    })
  }

  /** `DELETE /conversations/{id}`: stop its run, forget its messages and close its streams. */
  delete(conversationId: string): Response {
    const conversation = this.conversation(conversationId)
    if (conversation.deleted) {
      return DELETED()
    }
    if (!conversation.exists) {
      return NOT_FOUND()
    }
    Object.assign(conversation, { deleted: true, run: null, messages: [], events: [] })
    for (const close of conversation.closers) {
      close()
    }
    return new Response(null, { status: 204 })
  }

  /** Send an event of a run that no client asked for into the Conversation's latest run. */
  publishStray(conversationId: string): void {
    const conversation = this.conversation(conversationId)
    const stray: Run = { runId: newId(), questionId: newId(), answerId: newId(), question: '', startedAt: CREATED_AT }
    this.publish(conversation, stray, [{ type: 'token', data: { run_id: stray.runId, message_id: stray.answerId, text: 'Stray ' } }])
  }

  /** End the open event streams of a Conversation, as a dropped connection does (FM-33). */
  dropStreams(conversationId: string): void {
    for (const close of this.conversation(conversationId).closers) {
      close()
    }
  }

  private conversation(conversationId: string): Conversation {
    let conversation = this.conversations.get(conversationId)
    if (conversation === undefined) {
      conversation = {
        id: conversationId,
        exists: false,
        deleted: false,
        messages: [],
        run: null,
        events: [],
        createdAt: CREATED_AT,
        listeners: new Set(),
        closers: new Set(),
      }
      this.conversations.set(conversationId, conversation)
    }
    return conversation
  }

  private ask(conversation: Conversation, question: string): Response {
    if (this.refusal !== null) {
      const { status, code, message } = this.refusal
      this.refusal = null
      return refused(status, code, message)
    }
    if (conversation.deleted) {
      return refused(422, 'invalid_argument', DELETED_MESSAGE)
    }
    if (conversation.run !== null) {
      return refused(
        409,
        'answer_in_progress',
        'A question is already being answered in this conversation. Wait for its answer, then ask again.',
      )
    }
    this.asked.push(question)
    const run: Run = {
      runId: newId(),
      questionId: newId(),
      answerId: newId(),
      question,
      startedAt: new Date().toISOString(),
    }
    Object.assign(conversation, { exists: true, run, events: [] })
    void this.answer(conversation, run, this.outcomes.shift() ?? { kind: 'answer', text: 'It opens at nine [1].' })
    return json({ run_id: run.runId, question_id: run.questionId, answer_id: run.answerId }, 202)
  }

  private async answer(conversation: Conversation, run: Run, outcome: Outcome): Promise<void> {
    const { runId } = run
    await new Promise((resolve) => setTimeout(resolve, 10))
    if (outcome.kind === 'fail') {
      conversation.run = null
      this.publish(conversation, run, [{ type: 'error', data: { run_id: runId, code: 'answer_failed', message: outcome.error } }])
      return
    }
    if (this.gate !== null && this.gateStage === 'before-text') {
      await this.gate
    }
    if (conversation.run !== run) {
      return
    }
    const words = outcome.text.split(/(?<= )/).filter((word) => word !== '')
    this.publish(
      conversation,
      run,
      words.map((text) => ({ type: 'token', data: { run_id: runId, message_id: run.answerId, text } })),
    )
    const info: AnswerInfo = {
      message_id: run.answerId,
      status: outcome.status ?? 'supported',
      model_name: outcome.modelName === undefined ? 'fake-model' : outcome.modelName,
      citations: outcome.citations ?? [],
    }
    if (this.gate !== null && this.gateStage === 'before-signals') {
      await this.gate
    }
    if (conversation.run !== run) {
      return
    }
    const now = new Date().toISOString()
    const question: StoredMessage = { id: run.questionId, kind: 'question', content: run.question, created_at: now, answer: null }
    const answer: StoredMessage = { id: run.answerId, kind: 'answer', content: outcome.text, created_at: now, answer: info }
    conversation.messages.push(question, answer)
    conversation.run = null
    this.publish(conversation, run, [
      { type: 'answer', data: { ...info, run_id: runId } },
      {
        type: 'stored',
        data: {
          run_id: runId,
          conversation: {
            id: conversation.id,
            title: conversation.messages[0]?.content ?? run.question,
            created_at: conversation.createdAt,
            updated_at: now,
          },
          question,
          answer,
        },
      },
      { type: 'completed', data: { run_id: runId } },
    ])
  }

  private publish(conversation: Conversation, run: Run, events: Omit<ChatEvent, 'id'>[]): void {
    for (const event of events) {
      conversation.events.push({ ...event, id: `${run.runId}:${String(conversation.events.length)}` } as ChatEvent)
    }
    for (const listener of conversation.listeners) {
      listener()
    }
  }

  /** The latest run's events from `from` on, then the new ones, until the Conversation is deleted. */
  private stream(conversation: Conversation, from: number, signal: AbortSignal): Response {
    const encoder = new TextEncoder()
    let sent = from
    let flush: () => void = () => undefined
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        flush = () => {
          for (const event of conversation.events.slice(sent)) {
            controller.enqueue(encoder.encode(sse(event)))
          }
          sent = Math.max(sent, conversation.events.length)
        }
        conversation.listeners.add(flush)
        const close = () => {
          if (conversation.closers.delete(close)) {
            conversation.listeners.delete(flush)
            controller.close()
          }
        }
        conversation.closers.add(close)
        signal.addEventListener('abort', close)
        // The api's keep-alive comment.
        controller.enqueue(encoder.encode(': \n\n'))
        flush()
      },
      cancel: () => {
        conversation.listeners.delete(flush)
      },
    })
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
  }
}
