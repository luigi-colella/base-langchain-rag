/** The `ingest` queue on Redis (docs/architecture.md#ingestion); its processor runs in this process. */
import { BullModule } from '@nestjs/bullmq'
import { Module } from '@nestjs/common'

export const INGEST_QUEUE = 'ingest'

@Module({
  imports: [BullModule.registerQueue({ name: INGEST_QUEUE })],
  exports: [BullModule],
})
export class IngestionModule {}
