/** Stored Conversations (docs/architecture.md#conversations). */
import { Injectable, NotImplementedException } from '@nestjs/common'
import type { ConversationMessages, ConversationSummary } from './dto/conversation.dto.js'

/* v8 ignore start -- @preserve: stubs of the API contract, implemented by the chat phase */
@Injectable()
export class ConversationsService {
  /** The most recently active Conversations with an answered Question. */
  recent(): Promise<ConversationSummary[]> {
    throw new NotImplementedException()
  }

  summary(_conversationId: string): Promise<ConversationSummary> {
    throw new NotImplementedException()
  }

  messages(_conversationId: string): Promise<ConversationMessages> {
    throw new NotImplementedException()
  }

  /** Delete a Conversation; a Question being answered is stopped first (FM-61, FM-62). */
  delete(_conversationId: string): Promise<void> {
    throw new NotImplementedException()
  }
}
/* v8 ignore stop -- @preserve */
