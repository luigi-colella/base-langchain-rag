/**
 * Routes of the Library: Documents, their cited passages, and Pending Uploads
 * (docs/architecture.md#documents-api).
 */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import type { DocumentDetails, DocumentSummary, Passage, PendingUpload, RetriedDocuments } from '../../shared/api.js'
import { ApiLimited, UploadLimited } from '../common/throttling.js'
import { UuidParam } from '../common/uuid-param.js'
import { DocumentsService, type UploadedMarkdown, type UploadOutcome } from './documents.service.js'
import { UploadDocumentForm } from './dto/upload.dto.js'
import { fileNameOf, markdownFilePipe, MULTER_OPTIONS } from './markdown-file.pipe.js'

function markdown(file: Express.Multer.File): UploadedMarkdown {
  return { fileName: fileNameOf(file.originalname), data: file.buffer }
}

/** Answer 201 with the new Document, or 202 with the Pending Upload to confirm. */
function createdOrPending(outcome: UploadOutcome, response: Response): DocumentSummary | PendingUpload {
  if (outcome.kind === 'created') {
    return outcome.document
  }
  response.status(HttpStatus.ACCEPTED)
  return outcome.pendingUpload
}

@ApiLimited()
@Controller()
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  /** Every Document with its status, newest first. */
  @Get('documents')
  listDocuments(): Promise<DocumentSummary[]> {
    return this.documents.list()
  }

  /**
   * Upload a Markdown file. A file with the name of an existing Document is refused with
   * `name_conflict`, unless `keep_both` is set; to replace that Document, use its replace route.
   */
  @Post('documents')
  @UploadLimited()
  @UseInterceptors(FileInterceptor('file', MULTER_OPTIONS))
  async uploadDocument(
    @UploadedFile(markdownFilePipe) file: Express.Multer.File,
    @Body() form: UploadDocumentForm,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DocumentSummary | PendingUpload> {
    return createdOrPending(await this.documents.upload(markdown(file), form.keep_both === true), response)
  }

  /** Queue every failed Document for ingestion again. */
  @Post('documents/retry-failed')
  @HttpCode(HttpStatus.OK)
  @UploadLimited()
  async retryFailedDocuments(): Promise<RetriedDocuments> {
    return { document_ids: await this.documents.retryAllFailed() }
  }

  /** A Document with its text and the number of Answers that cite it. */
  @Get('documents/:document_id')
  getDocument(@UuidParam('document_id') documentId: string): Promise<DocumentDetails> {
    return this.documents.get(documentId)
  }

  /** Delete a Document, its Chunks and the excerpts cited by past Answers. */
  @Delete('documents/:document_id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteDocument(@UuidParam('document_id') documentId: string): Promise<void> {
    return this.documents.delete(documentId)
  }

  /** Delete the Document and upload the file in its place, in one transaction. */
  @Post('documents/:document_id/replace')
  @UploadLimited()
  @UseInterceptors(FileInterceptor('file', MULTER_OPTIONS))
  async replaceDocument(
    @UuidParam('document_id') documentId: string,
    @UploadedFile(markdownFilePipe) file: Express.Multer.File,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DocumentSummary | PendingUpload> {
    return createdOrPending(await this.documents.replace(documentId, markdown(file)), response)
  }

  /** Queue a failed or stuck Document for ingestion again. */
  @Post('documents/:document_id/retry')
  @HttpCode(HttpStatus.OK)
  @UploadLimited()
  retryDocument(@UuidParam('document_id') documentId: string): Promise<DocumentSummary> {
    return this.documents.retry(documentId)
  }

  /** Where a Chunk of the Document lies in its text, such as a cited passage (FM-58). */
  @Get('documents/:document_id/passages/:chunk_id')
  getPassage(
    @UuidParam('document_id') documentId: string,
    @UuidParam('chunk_id') chunkId: string,
  ): Promise<Passage> {
    return this.documents.passage(documentId, chunkId)
  }
}

@ApiLimited()
@Controller('pending-uploads')
export class PendingUploadsController {
  constructor(private readonly documents: DocumentsService) {}

  /** Remove the `<script>` elements and add the file to the Library. */
  @Post(':pending_upload_id/confirm')
  @UploadLimited()
  confirmPendingUpload(@UuidParam('pending_upload_id') pendingUploadId: string): Promise<DocumentSummary> {
    return this.documents.confirm(pendingUploadId)
  }

  /** Discard the upload. */
  @Delete(':pending_upload_id')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelPendingUpload(@UuidParam('pending_upload_id') pendingUploadId: string): Promise<void> {
    return this.documents.cancel(pendingUploadId)
  }
}
