/** Asking Questions and following their Answers as Server-Sent Events (docs/architecture.md#streaming). */
import { Body, Controller, Get, Headers, HttpCode, HttpStatus, type MessageEvent, Post, Sse } from '@nestjs/common'
import { Observable } from 'rxjs'
import type { AcceptedQuestion, ChatEvent, ConversationMessages } from '../../shared/api.js'
import { ApiLimited } from '../common/throttling.js'
import { UuidParam } from '../common/uuid-param.js'
import { ChatService } from './chat.service.js'
import { QuestionRequest } from './dto/question.dto.js'

/** Milliseconds of silence after which a stream gets a keep-alive comment, which clients ignore. */
export const KEEP_ALIVE_MS = 15_000

/** Write an event as a Server-Sent Event: its type, its JSON body and its id. */
export function toMessageEvent(event: ChatEvent): MessageEvent {
  return { id: event.id, type: event.type, data: event.data }
}

/** The events as Server-Sent Events, with a keep-alive comment after every `KEEP_ALIVE_MS` of silence. */
export function withKeepAlive(events: Observable<ChatEvent>, keepAliveMs = KEEP_ALIVE_MS): Observable<MessageEvent> {
  return new Observable<MessageEvent>((subscriber) => {
    let timer: NodeJS.Timeout | undefined
    const idle = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        subscriber.next({ comment: '' })
        idle()
      }, keepAliveMs)
    }
    idle()
    const subscription = events.subscribe({
      next: (event) => {
        subscriber.next(toMessageEvent(event))
        idle()
      },
      error: (error: unknown) => {
        subscriber.error(error)
      },
      complete: () => {
        subscriber.complete()
      },
    })
    return () => {
      clearTimeout(timer)
      subscription.unsubscribe()
    }
  })
}

@ApiLimited()
@Controller('conversations/:conversation_id')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /**
   * Ask a Question; the first one creates the Conversation. Refused with `invalid_argument`
   * when the Question is empty or too long, or the Conversation was deleted, and with
   * `answer_in_progress` while another Question of the Conversation is being answered.
   */
  @Post('questions')
  @HttpCode(HttpStatus.ACCEPTED)
  askQuestion(
    @UuidParam('conversation_id') conversationId: string,
    @Body() request: QuestionRequest,
  ): Promise<AcceptedQuestion> {
    return this.chat.ask(conversationId, request.question)
  }

  /**
   * The Conversation's events as Server-Sent Events: the current run's events after
   * `Last-Event-ID` (all of them without it), then the new ones. The stream ends when the
   * Conversation is deleted; a deleted Conversation is refused with `conversation_deleted`.
   */
  @Sse('events')
  async streamEvents(
    @UuidParam('conversation_id') conversationId: string,
    @Headers('last-event-id') lastEventId?: string,
  ): Promise<Observable<MessageEvent>> {
    return withKeepAlive(await this.chat.events(conversationId, lastEventId))
  }

  /** The stored messages of a Conversation with their Answers' signals, and the Question being answered. */
  @Get('messages')
  getMessages(@UuidParam('conversation_id') conversationId: string): Promise<ConversationMessages> {
    return this.chat.messages(conversationId)
  }
}
