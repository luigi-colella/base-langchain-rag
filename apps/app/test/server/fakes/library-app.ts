/**
 * The documents API with the real Library and ingestion, on in-memory fakes of PostgreSQL
 * (`FakeDatabase`), the Redis queue (`FakeQueue`) and an in-memory cache, with deterministic
 * embeddings.
 */
import type { Embeddings } from '@langchain/core/embeddings'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { getQueueToken } from '@nestjs/bullmq'
import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { ConfigModule } from '@nestjs/config'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import { createCache } from 'cache-manager'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { DataSource } from 'typeorm'
import { EMBEDDINGS } from '../../../src/server/ai/embeddings.provider.js'
import { configureApp } from '../../../src/server/app.setup.js'
import { EMBEDDING_DIMENSIONS } from '../../../src/server/database/entities/chunk.entity.js'
import { DocumentsController, PendingUploadsController } from '../../../src/server/documents/documents.controller.js'
import { DocumentsService } from '../../../src/server/documents/documents.service.js'
import { INGEST_QUEUE, type IngestJobData, IngestQueue } from '../../../src/server/ingestion/ingest-queue.js'
import { IngestProcessor } from '../../../src/server/ingestion/ingest.processor.js'
import { IngestionService } from '../../../src/server/ingestion/ingestion.service.js'
import { Indexer } from '../../../src/server/ingestion/indexer.js'
import { FakeDatabase } from './database.js'

/** A job the Library added to the queue. */
export interface QueuedJob {
  name: string
  data: IngestJobData
  options: Record<string, unknown>
}

/** The `ingest` queue: records the jobs added, or refuses them. */
export class FakeQueue {
  readonly added: QueuedJob[] = []
  /** Makes `add` reject with this error. */
  error: Error | null = null
  /** Makes `add` never settle, as with Redis unreachable. */
  hang = false

  add(name: string, data: IngestJobData, options: Record<string, unknown>): Promise<unknown> {
    if (this.hang) {
      return new Promise(() => undefined)
    }
    if (this.error !== null) {
      return Promise.reject(this.error)
    }
    this.added.push({ name, data, options })
    return Promise.resolve({ id: options.jobId })
  }

  /** The ids of the Documents queued, in order. */
  documentIds(): string[] {
    return this.added.map((job) => job.data.document_id)
  }
}

export interface LibraryOptions {
  embeddings?: Embeddings
  settings?: Record<string, unknown>
}

export const SETTINGS = {
  DOCUMENTS_STUCK_AFTER_SECONDS: 900,
  INGEST_MAX_ATTEMPTS: 5,
  INGEST_TIMEOUT_SECONDS: 300,
  INGEST_CONCURRENCY: 1,
}

export async function libraryApp(options: LibraryOptions = {}) {
  const database = new FakeDatabase()
  const queue = new FakeQueue()
  const cache = createCache()
  const embeddings = options.embeddings ?? new SyntheticEmbeddings({ vectorSize: EMBEDDING_DIMENSIONS })
  const settings = { ...SETTINGS, ...options.settings }
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ ignoreEnvFile: true, load: [() => settings] })],
    controllers: [DocumentsController, PendingUploadsController],
    providers: [
      DocumentsService,
      IngestQueue,
      IngestionService,
      Indexer,
      { provide: getQueueToken(INGEST_QUEUE), useValue: queue },
      { provide: DataSource, useValue: database.dataSource() },
      { provide: CACHE_MANAGER, useValue: cache },
      { provide: EMBEDDINGS, useValue: embeddings },
    ],
  }).compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false })
  configureApp(app, 'loopback')
  await app.init()
  const server = app.getHttpServer() as App
  const ingestion = moduleRef.get(IngestionService)

  /** Run the queued jobs, in order, as the processor does; return the errors they threw. */
  async function ingestQueued(): Promise<unknown[]> {
    const errors: unknown[] = []
    for (const job of queue.added.splice(0)) {
      await ingestion.ingest(job.data.document_id).catch((error: unknown) => errors.push(error))
    }
    return errors
  }

  return {
    app,
    server,
    database,
    queue,
    cache,
    ingestion,
    library: moduleRef.get(DocumentsService),
    ingestQueued,
    upload: (fileName: string, content: string | Buffer, keepBoth?: boolean) => {
      const sent = request(server).post('/api/documents')
      if (keepBoth !== undefined) {
        void sent.field('keep_both', String(keepBoth))
      }
      return sent.attach('file', typeof content === 'string' ? Buffer.from(content) : content, fileName)
    },
    replace: (documentId: string, fileName: string, content: string) =>
      request(server).post(`/api/documents/${documentId}/replace`).attach('file', Buffer.from(content), fileName),
    get: (path: string) => request(server).get(`/api${path}`),
    post: (path: string) => request(server).post(`/api${path}`),
    delete: (path: string) => request(server).delete(`/api${path}`),
  }
}

export type LibraryApp = Awaited<ReturnType<typeof libraryApp>>

/** The message of the refusal of `content` as unsupported Markdown; checks that nothing is kept. */
export async function unsupportedMarkdownMessage(content: string): Promise<string> {
  const library = await libraryApp()
  try {
    const response = await library.upload('guide.md', content)
    if (response.status !== 422 || (response.body as { code: string }).code !== 'unsupported_markdown') {
      throw new Error(`not refused as unsupported Markdown: ${JSON.stringify(response.body)}`)
    }
    const documents = await library.get('/documents')
    if ((documents.body as unknown[]).length > 0 || library.queue.added.length > 0) {
      throw new Error('a refused file was kept')
    }
    return (response.body as { message: string }).message
  } finally {
    await library.app.close()
  }
}

/** The processor of the `ingest` queue, with the services Nest would inject. */
export function processorOf(ingestion: IngestionService, config: unknown = {}): IngestProcessor {
  return Object.assign(new IngestProcessor(), { ingestion, config })
}
