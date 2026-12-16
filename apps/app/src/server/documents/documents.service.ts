/**
 * The Library: Documents and Pending Uploads (docs/architecture.md#upload-flow,
 * docs/architecture.md#document-lifecycle).
 */
import { Injectable, NotImplementedException } from '@nestjs/common'
import type { DocumentDetails, DocumentSummary, Passage } from './dto/document.dto.js'
import type { PendingUpload } from './dto/pending-upload.dto.js'

/** An upload either adds a Document, or waits for the user to confirm removing its scripts. */
export type UploadOutcome =
  | { kind: 'created'; document: DocumentSummary }
  | { kind: 'pending'; pendingUpload: PendingUpload }

/** The uploaded file, as the controller received it. */
export interface UploadedMarkdown {
  fileName: string
  data: Buffer
}

/* v8 ignore start -- @preserve: stubs of the API contract, implemented by the documents phase */
@Injectable()
export class DocumentsService {
  /** Every Document with its status, newest first. */
  list(): Promise<DocumentSummary[]> {
    throw new NotImplementedException()
  }

  upload(_file: UploadedMarkdown, _keepBoth: boolean): Promise<UploadOutcome> {
    throw new NotImplementedException()
  }

  get(_documentId: string): Promise<DocumentDetails> {
    throw new NotImplementedException()
  }

  delete(_documentId: string): Promise<void> {
    throw new NotImplementedException()
  }

  replace(_documentId: string, _file: UploadedMarkdown): Promise<UploadOutcome> {
    throw new NotImplementedException()
  }

  retry(_documentId: string): Promise<DocumentSummary> {
    throw new NotImplementedException()
  }

  retryAllFailed(): Promise<string[]> {
    throw new NotImplementedException()
  }

  passage(_documentId: string, _chunkId: string): Promise<Passage> {
    throw new NotImplementedException()
  }

  confirm(_pendingUploadId: string): Promise<DocumentSummary> {
    throw new NotImplementedException()
  }

  cancel(_pendingUploadId: string): Promise<void> {
    throw new NotImplementedException()
  }
}
/* v8 ignore stop -- @preserve */
