import { BullModule } from '@nestjs/bullmq'
import { CacheModule } from '@nestjs/cache-manager'
import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { APP_GUARD } from '@nestjs/core'
import { EventEmitterModule } from '@nestjs/event-emitter'
import { ServeStaticModule } from '@nestjs/serve-static'
import { ThrottlerModule } from '@nestjs/throttler'
import { TypeOrmModule } from '@nestjs/typeorm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ChatModule } from './chat/chat.module.js'
import { ApiThrottlerGuard } from './common/throttling.js'
import { validateEnvironment } from './config/environment.js'
import { ConversationsModule } from './conversations/conversations.module.js'
import { databaseOptions } from './database/database.options.js'
import { DocumentsModule } from './documents/documents.module.js'
import { HealthModule } from './health/health.module.js'
import { cacheOptions, queueOptions, throttlerOptions } from './infrastructure.js'

/** The built client, next to the built server: `dist/client`. */
export const CLIENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'client')

const inject = [ConfigService]

@Module({
  imports: [
    // The environment is the only source: compose passes every variable explicitly.
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnvironment }),
    TypeOrmModule.forRootAsync({ inject, useFactory: databaseOptions }),
    BullModule.forRootAsync({ inject, useFactory: queueOptions }),
    CacheModule.registerAsync({ isGlobal: true, inject, useFactory: cacheOptions }),
    ThrottlerModule.forRootAsync({ inject, useFactory: throttlerOptions }),
    EventEmitterModule.forRoot(),
    ServeStaticModule.forRoot({ rootPath: CLIENT_ROOT, exclude: ['/api/{*path}', '/healthz', '/readyz'] }),
    HealthModule,
    DocumentsModule,
    ConversationsModule,
    ChatModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ApiThrottlerGuard }],
})
export class AppModule {}
