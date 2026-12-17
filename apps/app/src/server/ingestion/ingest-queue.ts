/**
 * Publishing ingest jobs on the `ingest` queue (docs/architecture.md#ingestion).
 *
 * A job's id is its Document's id, so BullMQ keeps at most one job per Document: adding a job
 * while another one waits for the same Document adds nothing. Finished jobs are removed, so that
 * Retry can add the Document's job again.
 */
import { InjectQueue } from '@nestjs/bullmq'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Queue } from 'bullmq'
import type { Environment } from '../config/environment.js'

export const INGEST_QUEUE = 'ingest'
export const INGEST_JOB = 'ingest'

/** The backoff of a failed ingest job, computed by `ingestBackoff`. */
export const INGEST_BACKOFF = 'ingest'
export const BACKOFF_BASE_MS = 10_000
export const BACKOFF_MAX_MS = 10 * 60_000

/** How long publishing may wait for Redis before the Document is failed. */
export const PUBLISH_TIMEOUT_MS = 5_000

export interface IngestJobData {
  document_id: string
}

/**
 * Exponential backoff with jitter: between half and all of `10 s × 2^(attempt − 1)`, capped at
 * 10 minutes; BullMQ calls it with the number of attempts made.
 */
export function ingestBackoff(attemptsMade: number): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (attemptsMade - 1))
  return Math.round(ceiling / 2 + (ceiling / 2) * Math.random())
}

/** Resolve with `work`, or reject once `milliseconds` have passed. */
export async function withTimeout<T>(work: Promise<T>, milliseconds: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what} timed out after ${String(milliseconds)} ms`))
    }, milliseconds)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

@Injectable()
export class IngestQueue {
  constructor(
    @InjectQueue(INGEST_QUEUE) private readonly queue: Queue<IngestJobData>,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  /** Queue the Document for ingestion; reject if Redis does not take the job. */
  async publish(documentId: string): Promise<void> {
    const job = this.queue.add(
      INGEST_JOB,
      { document_id: documentId },
      {
        jobId: documentId,
        attempts: this.config.get('INGEST_MAX_ATTEMPTS', { infer: true }),
        backoff: { type: INGEST_BACKOFF },
        removeOnComplete: true,
        removeOnFail: true,
      },
    )
    await withTimeout(job, PUBLISH_TIMEOUT_MS, 'queueing the ingest job')
  }
}
