/** The `ingest` queue on Redis and its processor, in this process (docs/architecture.md#ingestion). */
import { BullModule } from '@nestjs/bullmq'
import { Module } from '@nestjs/common'
import { AiModule } from '../ai/ai.module.js'
import { INGEST_QUEUE, IngestQueue } from './ingest-queue.js'
import { IngestProcessor } from './ingest.processor.js'
import { IngestionService } from './ingestion.service.js'
import { Indexer } from './indexer.js'

export { INGEST_QUEUE }

@Module({
  imports: [BullModule.registerQueue({ name: INGEST_QUEUE }), AiModule],
  providers: [IngestQueue, IngestProcessor, IngestionService, Indexer],
  exports: [BullModule, IngestQueue],
})
export class IngestionModule {}
