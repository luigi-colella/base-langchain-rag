/** Asking Questions and following their Answers as Server-Sent Events (docs/architecture.md#streaming). */
import { Body, Controller, Headers, HttpCode, HttpStatus, type MessageEvent, Post, Sse } from '@nestjs/common'
import { ApiExtraModels, ApiHeader, ApiOkResponse, ApiProduces, ApiTags, getSchemaPath } from '@nestjs/swagger'
import { map, type Observable } from 'rxjs'
import { ApiErrors } from '../common/api-errors.decorator.js'
import { ApiLimited } from '../common/throttling.js'
import { UuidParam } from '../common/uuid-param.js'
import { ChatService } from './chat.service.js'
import { CHAT_EVENT_MODELS, type ChatEvent } from './dto/chat-event.dto.js'
import { AcceptedQuestion, QuestionRequest } from './dto/question.dto.js'

/** Write an event as a Server-Sent Event: its type, its JSON body and its id. */
export function toMessageEvent(event: ChatEvent): MessageEvent {
  return { id: event.id, type: event.type, data: event.data }
}

@ApiTags('conversations')
@ApiErrors(HttpStatus.TOO_MANY_REQUESTS)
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
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY, HttpStatus.SERVICE_UNAVAILABLE)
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
  @ApiProduces('text/event-stream')
  @ApiExtraModels(...CHAT_EVENT_MODELS)
  @ApiOkResponse({
    description:
      'Server-Sent Events: `event` is token, answer, stored, error or completed, and `data` the matching JSON body.',
    content: {
      'text/event-stream': {
        schema: { oneOf: CHAT_EVENT_MODELS.map((model) => ({ $ref: getSchemaPath(model) })) },
      },
    },
  })
  @ApiHeader({
    name: 'last-event-id',
    required: false,
    description: 'The id of the last event received: the stream replays the current run after it.',
  })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  async streamEvents(
    @UuidParam('conversation_id') conversationId: string,
    @Headers('last-event-id') lastEventId?: string,
  ): Promise<Observable<MessageEvent>> {
    return (await this.chat.events(conversationId, lastEventId)).pipe(map(toMessageEvent))
  }
}
