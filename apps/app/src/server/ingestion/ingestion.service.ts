/**
 * The ingestion of a Document, in three steps (docs/architecture.md#ingestion):
 *
 * 1. Start: one transaction moves the Document from `pending` (or `processing`, when BullMQ runs
 *    a stalled job again) to `processing` and counts the attempt. A Document that is `indexed`,
 *    `failed` or deleted is skipped.
 * 2. Index: split and embed its text, outside any transaction.
 * 3. Finish: one transaction replaces the Document's Chunks and marks it `indexed`, unless it was
 *    deleted, or reset by Retry, meanwhile. Indexing again replaces the same Chunks: it is
 *    idempotent (FM-19).
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { UnrecoverableError } from 'bullmq'
import { DataSource, In, type EntityManager } from 'typeorm'
import type { Environment } from '../config/environment.js'
import { ChunkEntity } from '../database/entities/chunk.entity.js'
import type { DocumentStatus } from '../../shared/api.js'
import { DocumentEntity } from '../database/entities/document.entity.js'
import { permanentFailureReason } from './failures.js'
import { withTimeout } from './ingest-queue.js'
import { type ChunkRow, Indexer } from './indexer.js'

const IN_INGESTION: DocumentStatus[] = ['pending', 'processing']

interface Started {
  content: string
  attempt: number
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name)

  constructor(
    private readonly dataSource: DataSource,
    private readonly indexer: Indexer,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  /**
   * Ingest the Document. Throw `UnrecoverableError` with the failure reason when retrying cannot
   * help; any other error is transient and BullMQ retries the job.
   */
  async ingest(documentId: string): Promise<void> {
    const started = await this.start(documentId)
    if (started === null) {
      return
    }
    const timeout = this.config.get('INGEST_TIMEOUT_SECONDS', { infer: true }) * 1000
    let chunks: ChunkRow[]
    try {
      chunks = await withTimeout(this.indexer.chunks(documentId, started.content), timeout, 'indexing')
    } catch (error) {
      const reason = permanentFailureReason(error)
      throw reason === null ? error : new UnrecoverableError(reason)
    }
    await this.finish(documentId, started.attempt, chunks)
  }

  /** Fail the Document with `reason`, unless it left ingestion meanwhile. */
  async fail(documentId: string, reason: string): Promise<void> {
    this.logger.warn(`document ${documentId} failed: ${reason}`)
    await this.dataSource
      .getRepository(DocumentEntity)
      .update(
        { id: documentId, status: In(IN_INGESTION) },
        { status: 'failed', failure_reason: reason, status_changed_at: new Date() },
      )
  }

  private async start(documentId: string): Promise<Started | null> {
    return this.dataSource.transaction(async (manager) => {
      const document = await this.locked(manager, documentId)
      if (document === null || !IN_INGESTION.includes(document.status)) {
        this.logger.log(`job skipped: document ${documentId} is ${document?.status ?? 'deleted'}`)
        return null
      }
      const attempt = document.ingest_attempts + 1
      await manager
        .getRepository(DocumentEntity)
        .update({ id: documentId }, { status: 'processing', ingest_attempts: attempt, status_changed_at: new Date() })
      return { content: document.content, attempt }
    })
  }

  private async finish(documentId: string, attempt: number, chunks: ChunkRow[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const document = await this.locked(manager, documentId)
      if (document?.status !== 'processing' || document.ingest_attempts !== attempt) {
        this.logger.log(`indexing discarded: document ${documentId} was deleted or retried meanwhile`)
        return
      }
      const chunkRepository = manager.getRepository(ChunkEntity)
      await chunkRepository.delete({ document_id: documentId })
      if (chunks.length > 0) {
        await chunkRepository.insert(chunks)
      }
      await manager
        .getRepository(DocumentEntity)
        .update({ id: documentId }, { status: 'indexed', status_changed_at: new Date() })
      this.logger.log(`document ${documentId} indexed: ${String(chunks.length)} chunks`)
    })
  }

  private locked(manager: EntityManager, documentId: string): Promise<DocumentEntity | null> {
    return manager
      .getRepository(DocumentEntity)
      .findOne({ where: { id: documentId }, lock: { mode: 'pessimistic_write' } })
  }
}
