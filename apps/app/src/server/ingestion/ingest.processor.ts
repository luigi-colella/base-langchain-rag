/**
 * The worker of the `ingest` queue, in this process (docs/architecture.md#ingestion). BullMQ
 * retries a failed job with backoff up to `INGEST_MAX_ATTEMPTS` attempts, runs again a job whose
 * worker stopped (a stalled job), and keeps the jobs in Redis across restarts.
 */
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq'
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Job } from 'bullmq'
import type { Environment } from '../config/environment.js'
import { EXHAUSTED_REASON } from './failures.js'
import { INGEST_QUEUE, ingestBackoff, type IngestJobData } from './ingest-queue.js'
import { IngestionService } from './ingestion.service.js'

const logger = new Logger('IngestProcessor')

@Processor(INGEST_QUEUE, { settings: { backoffStrategy: ingestBackoff } })
export class IngestProcessor extends WorkerHost implements OnApplicationBootstrap {
  // Injected properties: the parameters of a constructor (that `WorkerHost` would need) carry
  // the same typeof checks in their metadata, but no comment can exclude them from coverage.
  /* v8 ignore next 4 -- @preserve: the metadata of an injected type is guarded by a typeof check that is always true */
  @Inject(IngestionService)
  private readonly ingestion!: IngestionService
  @Inject(ConfigService)
  private readonly config!: ConfigService<Environment, true>

  onApplicationBootstrap(): void {
    this.worker.concurrency = this.config.get('INGEST_CONCURRENCY', { infer: true })
  }

  async process(job: Job<IngestJobData>): Promise<void> {
    await this.ingestion.ingest(job.data.document_id)
  }

  /**
   * Fail the Document once its job failed for good: after its last attempt, or at once for an
   * `UnrecoverableError`. BullMQ sets `finishedOn` only then; otherwise the job is retried.
   */
  // `Error & …`: the decorator metadata of this type is `Object`, not a typeof check of a global.
  @OnWorkerEvent('failed')
  async onFailed(job: Job<IngestJobData> | undefined, error: Error & { name: string }): Promise<void> {
    if (job?.finishedOn === undefined) {
      logger.warn(`ingestion failed, retried later: ${error.message}`)
      return
    }
    const reason = error.name === 'UnrecoverableError' ? error.message : EXHAUSTED_REASON
    try {
      await this.ingestion.fail(job.data.document_id, reason)
    } catch (failure) {
      // The Document stays in ingestion: once stuck, the user can retry it.
      logger.error(failure)
    }
  }
}
