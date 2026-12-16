import { InjectQueue } from '@nestjs/bullmq'
import { Injectable } from '@nestjs/common'
import { HealthIndicatorService } from '@nestjs/terminus'
import type { Queue } from 'bullmq'
import { INGEST_QUEUE } from '../ingestion/ingestion.module.js'

/** Redis answers: the ingest queue can read its waiting jobs. */
@Injectable()
export class RedisHealthIndicator {
  constructor(
    @InjectQueue(INGEST_QUEUE) private readonly queue: Queue,
    private readonly indicators: HealthIndicatorService,
  ) {}

  pingCheck(key: string, timeoutMilliseconds: number) {
    return this.indicators
      .check(key)
      .attempt(async () => {
        await this.queue.getJobCounts('wait')
      })
      .withTimeout(timeoutMilliseconds)
  }
}
