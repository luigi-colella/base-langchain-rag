import { Module } from '@nestjs/common'
import { ConversationsModule } from '../conversations/conversations.module.js'
import { RagModule } from '../rag/rag.module.js'
import { ChatController } from './chat.controller.js'
import { ChatService } from './chat.service.js'

@Module({
  imports: [ConversationsModule, RagModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
