import { Module } from '@nestjs/common'
import { IngestionModule } from '../ingestion/ingestion.module.js'
import { DocumentsController, PendingUploadsController } from './documents.controller.js'
import { DocumentsService } from './documents.service.js'

@Module({
  imports: [IngestionModule],
  controllers: [DocumentsController, PendingUploadsController],
  providers: [DocumentsService],
})
export class DocumentsModule {}
