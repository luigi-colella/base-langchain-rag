/** The whole app on the integration services, with fake AI models unless a test replaces them. */
import type { Embeddings } from '@langchain/core/embeddings'
import { getQueueToken } from '@nestjs/bullmq'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import type { Queue } from 'bullmq'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { DataSource } from 'typeorm'
import { inject, vi } from 'vitest'

export interface AppOptions {
  embeddings?: Embeddings
  settings?: Record<string, string>
}

export async function integrationApp(options: AppOptions = {}) {
  Object.assign(process.env, inject('services'), { FAKE_AI_MODELS: 'true', ...options.settings })
  // `ConfigModule.forRoot` reads the environment when the module is evaluated: evaluate it again.
  vi.resetModules()
  const { AppModule } = await import('../../src/server/app.module.js')
  let builder = Test.createTestingModule({ imports: [AppModule] })
  if (options.embeddings !== undefined) {
    const { EMBEDDINGS } = await import('../../src/server/ai/embeddings.provider.js')
    builder = builder.overrideProvider(EMBEDDINGS).useValue(options.embeddings)
  }
  const moduleRef = await builder.compile()
  const { configureApp } = await import('../../src/server/app.setup.js')
  const { INGEST_QUEUE } = await import('../../src/server/ingestion/ingest-queue.js')
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] })
  configureApp(app, 'loopback')
  await app.init()
  const dataSource = app.get(DataSource)
  const queue = app.get<Queue>(getQueueToken(INGEST_QUEUE))
  await dataSource.query('TRUNCATE citations, messages, conversations, chunks, documents CASCADE')
  await queue.obliterate({ force: true })
  const server = app.getHttpServer() as App
  return {
    app,
    dataSource,
    queue,
    upload: (fileName: string, content: string) =>
      request(server).post('/api/documents').attach('file', Buffer.from(content), fileName),
    get: (path: string) => request(server).get(`/api${path}`),
    post: (path: string) => request(server).post(`/api${path}`),
    delete: (path: string) => request(server).delete(`/api${path}`),
    /** The status of the Document once `until` accepts it, or after 30 seconds. */
    async statusOf(id: string, until: (status: string) => boolean = (status) => status === 'indexed' || status === 'failed') {
      for (let tries = 0; tries < 300; tries++) {
        const [row] = await dataSource.query<{ status: string; failure_reason: string | null; ingest_attempts: number }[]>(
          'SELECT status, failure_reason, ingest_attempts FROM documents WHERE id = $1',
          [id],
        )
        if (row !== undefined && until(row.status)) {
          return row
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error(`document ${id} did not reach the expected status`)
    },
  }
}

export type IntegrationApp = Awaited<ReturnType<typeof integrationApp>>
