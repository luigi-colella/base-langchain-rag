/** The API's controllers, as configured in production, with every service replaced by a mock. */
import { APP_GUARD } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import { ThrottlerModule } from '@nestjs/throttler'
import type { App } from 'supertest/types.js'
import { vi } from 'vitest'
import { configureApp } from '../../../src/server/app.setup.js'
import { ChatController } from '../../../src/server/chat/chat.controller.js'
import { ChatService } from '../../../src/server/chat/chat.service.js'
import { ConversationsController } from '../../../src/server/conversations/conversations.controller.js'
import { ConversationsService } from '../../../src/server/conversations/conversations.service.js'
import { DocumentsController, PendingUploadsController } from '../../../src/server/documents/documents.controller.js'
import { DocumentsService } from '../../../src/server/documents/documents.service.js'
import { ApiThrottlerGuard } from '../../../src/server/common/throttling.js'
import { throttlerOptions, type AppConfig } from '../../../src/server/infrastructure.js'

function mockOf<T extends object>(prototype: T): Record<keyof T, ReturnType<typeof vi.fn>> {
  return Object.fromEntries(
    Object.getOwnPropertyNames(prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => [name, vi.fn()]),
  ) as Record<keyof T, ReturnType<typeof vi.fn>>
}

export interface RateLimits {
  RATE_LIMIT_API?: string
  RATE_LIMIT_UPLOADS?: string
}

export async function apiApp(limits: RateLimits = {}) {
  const documents = mockOf(DocumentsService.prototype)
  const conversations = mockOf(ConversationsService.prototype)
  const chat = mockOf(ChatService.prototype)
  const settings = { RATE_LIMIT_API: '10000/minute', RATE_LIMIT_UPLOADS: '10000/minute', ...limits }
  const config = { get: (name: keyof RateLimits) => settings[name] } as unknown as AppConfig
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(throttlerOptions(config))],
    controllers: [DocumentsController, PendingUploadsController, ConversationsController, ChatController],
    providers: [
      { provide: DocumentsService, useValue: documents },
      { provide: ConversationsService, useValue: conversations },
      { provide: ChatService, useValue: chat },
      { provide: APP_GUARD, useClass: ApiThrottlerGuard },
    ],
  }).compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false })
  configureApp(app, 'loopback')
  await app.init()
  return { app, server: app.getHttpServer() as App, documents, conversations, chat }
}
