/** Routes of Conversations (docs/architecture.md#conversations). */
import { Controller, Delete, Get, HttpCode, HttpStatus } from '@nestjs/common'
import { ApiLimited } from '../common/throttling.js'
import { UuidParam } from '../common/uuid-param.js'
import { ConversationsService } from './conversations.service.js'
import type { ConversationSummary } from '../../shared/api.js'

@ApiLimited()
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  /** The most recently active Conversations with an answered Question. */
  @Get()
  listConversations(): Promise<ConversationSummary[]> {
    return this.conversations.recent()
  }

  /**
   * A Conversation's title and dates: `conversation_not_found` until its first Question is
   * asked, `conversation_deleted` once deleted.
   */
  @Get(':conversation_id')
  getConversation(@UuidParam('conversation_id') conversationId: string): Promise<ConversationSummary> {
    return this.conversations.summary(conversationId)
  }

  /**
   * Delete a Conversation's Questions, Answers and Citations, in one transaction. A Question
   * being answered is stopped first. Only the id stays, marked as deleted.
   */
  @Delete(':conversation_id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteConversation(@UuidParam('conversation_id') conversationId: string): Promise<void> {
    return this.conversations.delete(conversationId)
  }
}
