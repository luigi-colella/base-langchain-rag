/**
 * Answers Questions: one run at a time per Conversation, kept in memory with the events of the
 * current run for reconnecting clients (docs/architecture.md#streaming).
 */
import { Injectable, NotImplementedException } from '@nestjs/common'
import type { Observable } from 'rxjs'
import type { ChatEvent } from './dto/chat-event.dto.js'
import type { AcceptedQuestion } from './dto/question.dto.js'

/* v8 ignore start -- @preserve: stubs of the API contract, implemented by the chat phase */
@Injectable()
export class ChatService {
  /** Start answering a Question (FM-55, FM-63). */
  ask(_conversationId: string, _question: string): Promise<AcceptedQuestion> {
    throw new NotImplementedException()
  }

  /**
   * The Conversation's events: the current run's after `lastEventId`, then the new ones, until
   * the client leaves or the Conversation is deleted (FM-33, FM-64).
   */
  events(_conversationId: string, _lastEventId: string | undefined): Promise<Observable<ChatEvent>> {
    throw new NotImplementedException()
  }
}
/* v8 ignore stop -- @preserve */
