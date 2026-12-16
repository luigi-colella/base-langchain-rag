/** Routes of Conversations (docs/architecture.md#conversations). */
import { Controller, Delete, Get, HttpCode, HttpStatus } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { ApiErrors } from '../common/api-errors.decorator.js'
import { ApiLimited } from '../common/throttling.js'
import { UuidParam } from '../common/uuid-param.js'
import { ConversationsService } from './conversations.service.js'
import { ConversationMessages, ConversationSummary } from './dto/conversation.dto.js'

@ApiTags('conversations')
@ApiErrors(HttpStatus.TOO_MANY_REQUESTS)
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
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  getConversation(@UuidParam('conversation_id') conversationId: string): Promise<ConversationSummary> {
    return this.conversations.summary(conversationId)
  }

  /** The stored messages of a Conversation with their Answers' signals, and the Question being answered. */
  @Get(':conversation_id/messages')
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  getMessages(@UuidParam('conversation_id') conversationId: string): Promise<ConversationMessages> {
    return this.conversations.messages(conversationId)
  }

  /**
   * Delete a Conversation's Questions, Answers and Citations, in one transaction. A Question
   * being answered is stopped first. Only the id stays, marked as deleted.
   */
  @Delete(':conversation_id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  deleteConversation(@UuidParam('conversation_id') conversationId: string): Promise<void> {
    return this.conversations.delete(conversationId)
  }
}
