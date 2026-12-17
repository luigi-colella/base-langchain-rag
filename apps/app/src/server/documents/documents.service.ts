/**
 * The Library: Documents and Pending Uploads (docs/architecture.md#upload-flow,
 * docs/architecture.md#document-lifecycle).
 *
 * Every operation that creates or resets a Document commits it, then queues its ingest job. If
 * Redis does not take the job, the Document is failed, so that Retry is offered, and the user is
 * told (FM-16).
 */
import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Cache } from 'cache-manager'
import { randomUUID } from 'node:crypto'
import { DataSource, type EntityManager, Not, type QueryDeepPartialEntity, QueryFailedError } from 'typeorm'
import { Refusal } from '../common/api-error.js'
import type { ExistingDocument } from '../common/error-body.dto.js'
import type { Environment } from '../config/environment.js'
import { ChunkEntity } from '../database/entities/chunk.entity.js'
import { CitationEntity } from '../database/entities/citation.entity.js'
import { DocumentEntity, type DocumentStatus } from '../database/entities/document.entity.js'
import { NOT_QUEUED_REASON } from '../ingestion/failures.js'
import { IngestQueue } from '../ingestion/ingest-queue.js'
import { FINGERPRINT_VERSION } from '../markdown/fingerprint.js'
import type { ScriptElement } from '../markdown/scripts.js'
import type { DocumentDetails, DocumentSummary, Passage } from './dto/document.dto.js'
import type { PendingUpload } from './dto/pending-upload.dto.js'
import { locatePassage } from './passages.js'
import { confirmationMessage, type PreparedUpload, prepareUpload } from './uploads.js'
import { decodeUpload } from './validation.js'

/** How long a Pending Upload waits for confirmation (docs/architecture.md#scripts). */
export const PENDING_UPLOAD_LIFETIME_MS = 60 * 60 * 1000

const IN_INGESTION: DocumentStatus[] = ['pending', 'processing']

/** PostgreSQL's error code for a unique constraint violation. */
const UNIQUE_VIOLATION = '23505'

/** An upload either adds a Document, or waits for the user to confirm removing its scripts. */
export type UploadOutcome =
  | { kind: 'created'; document: DocumentSummary }
  | { kind: 'pending'; pendingUpload: PendingUpload }

/** The uploaded file, as the controller received it. */
export interface UploadedMarkdown {
  fileName: string
  data: Buffer
}

/**
 * A Pending Upload in the cache, until it expires. Confirming or cancelling it leaves a
 * tombstone until then, so that a second answer is told the upload no longer exists, while an
 * expired one is gone from the cache (FM-11).
 */
type CachedPendingUpload =
  | {
      id: string
      file_name: string
      /** The uploaded text, scripts included. */
      text: string
      size_bytes: number
      replaces_document_id: string | null
      expires_at: string
      scripts: ScriptElement[]
    }
  | { id: string; expires_at: string; answered: true }

function pendingUploadKey(id: string): string {
  return `pending-upload:${id}`
}

function existing(document: DocumentEntity): ExistingDocument {
  return { id: document.id, title: document.title, uploaded_at: document.created_at }
}

/** The insert of a Document refused by the unique Fingerprint: a concurrent identical upload won (FM-07). */
class FingerprintTaken extends Error {}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof QueryFailedError && (error.driverError as { code?: string }).code === UNIQUE_VIOLATION
}

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name)

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly ingestQueue: IngestQueue,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  /** Whether the Document is failed, or stuck in ingestion. */
  isRetryable(document: DocumentEntity): boolean {
    if (document.status === 'failed') {
      return true
    }
    const stuckAfter = this.config.get('DOCUMENTS_STUCK_AFTER_SECONDS', { infer: true }) * 1000
    return IN_INGESTION.includes(document.status) && document.status_changed_at.getTime() <= Date.now() - stuckAfter
  }

  /** Every Document with its status, newest first. */
  async list(): Promise<DocumentSummary[]> {
    const documents = await this.documents().find({ order: { created_at: 'DESC', id: 'ASC' } })
    return documents.map((document) => this.summary(document))
  }

  /** A Document with its text and the number of Answers that cite it. */
  async get(documentId: string): Promise<DocumentDetails> {
    const document = await this.documents().findOneBy({ id: documentId })
    if (document === null) {
      throw Refusal.documentNotFound()
    }
    const citations = await this.dataSource
      .getRepository(CitationEntity)
      .find({ where: { document_id: documentId }, select: { message_id: true } })
    return Object.assign(this.summary(document), {
      content: document.content,
      front_matter: document.front_matter,
      citing_answers: new Set(citations.map((citation) => citation.message_id)).size,
    })
  }

  /** Where the Chunk `chunkId` lies in the text of the Document `documentId` (FM-58). */
  async passage(documentId: string, chunkId: string): Promise<Passage> {
    const document = await this.documents().findOneBy({ id: documentId })
    if (document === null) {
      throw Refusal.documentNotFound()
    }
    const chunk = await this.dataSource.getRepository(ChunkEntity).findOneBy({ id: chunkId, document_id: documentId })
    const span = chunk === null ? null : locatePassage(document.content, chunk.content)
    if (chunk === null || span === null) {
      throw Refusal.passageNotFound()
    }
    return { chunk_id: chunk.id, heading_path: chunk.heading_path, ...span }
  }

  /**
   * Add a file to the Library, or hold it as a Pending Upload if it has scripts. Unless
   * `keepBoth` is set, a Document with the same file name refuses the upload, so the user can
   * choose between Replace and Keep both.
   */
  async upload(file: UploadedMarkdown, keepBoth: boolean): Promise<UploadOutcome> {
    const prepared = await prepareUpload(file.fileName, file.data.length, decodeUpload(file.data))
    await this.refuseDuplicate(prepared.fingerprint)
    if (!keepBoth) {
      const sameName = await this.documents().findOne({ where: { file_name: file.fileName }, order: { created_at: 'ASC' } })
      if (sameName !== null) {
        throw Refusal.nameConflict(file.fileName, existing(sameName))
      }
    }
    if (prepared.scripts.length > 0) {
      return { kind: 'pending', pendingUpload: await this.hold(prepared, null) }
    }
    return { kind: 'created', document: await this.store(prepared, null) }
  }

  /** Delete a Document and add the file in its place, in one transaction. */
  async replace(documentId: string, file: UploadedMarkdown): Promise<UploadOutcome> {
    const prepared = await prepareUpload(file.fileName, file.data.length, decodeUpload(file.data))
    if ((await this.documents().findOneBy({ id: documentId })) === null) {
      throw Refusal.documentNotFound()
    }
    await this.refuseDuplicate(prepared.fingerprint, documentId)
    if (prepared.scripts.length > 0) {
      return { kind: 'pending', pendingUpload: await this.hold(prepared, documentId) }
    }
    return { kind: 'created', document: await this.store(prepared, documentId) }
  }

  /** Store a Pending Upload without its scripts. */
  async confirm(pendingUploadId: string): Promise<DocumentSummary> {
    const pending = await this.cache.get<CachedPendingUpload>(pendingUploadKey(pendingUploadId))
    if (pending === undefined) {
      throw Refusal.pendingUploadExpired()
    }
    if ('answered' in pending) {
      throw Refusal.pendingUploadNotFound()
    }
    const prepared = await prepareUpload(pending.file_name, pending.size_bytes, pending.text)
    const document = await this.store(prepared, pending.replaces_document_id)
    await this.answer(pending)
    return document
  }

  /** Discard a Pending Upload. */
  async cancel(pendingUploadId: string): Promise<void> {
    const pending = await this.cache.get<CachedPendingUpload>(pendingUploadKey(pendingUploadId))
    if (pending === undefined || 'answered' in pending) {
      throw Refusal.pendingUploadNotFound()
    }
    await this.answer(pending)
  }

  /** Delete a Document, its Chunks and the excerpts that Answers cite, in one transaction. */
  async delete(documentId: string): Promise<void> {
    const deleted = await this.dataSource.transaction((manager) => this.deleteIn(manager, documentId))
    if (!deleted) {
      throw Refusal.documentNotFound()
    }
  }

  /** Queue a failed or stuck Document for ingestion again. */
  async retry(documentId: string): Promise<DocumentSummary> {
    const document = await this.dataSource.transaction(async (manager) => {
      const found = await manager
        .getRepository(DocumentEntity)
        .findOne({ where: { id: documentId }, lock: { mode: 'pessimistic_write' } })
      if (found === null) {
        throw Refusal.documentNotFound()
      }
      if (!this.isRetryable(found)) {
        throw Refusal.notRetryable()
      }
      return this.reset(manager, found)
    })
    await this.publish(document)
    return this.summary(document)
  }

  /** Queue every failed Document for ingestion again; return their ids. */
  async retryAllFailed(): Promise<string[]> {
    const documents = await this.dataSource.transaction(async (manager) => {
      const failed = await manager
        .getRepository(DocumentEntity)
        .find({ where: { status: 'failed' }, lock: { mode: 'pessimistic_write' } })
      return Promise.all(failed.map((document) => this.reset(manager, document)))
    })
    for (const document of documents) {
      await this.publish(document)
    }
    return documents.map((document) => document.id)
  }

  private documents() {
    return this.dataSource.getRepository(DocumentEntity)
  }

  private summary(document: DocumentEntity): DocumentSummary {
    return {
      id: document.id,
      file_name: document.file_name,
      title: document.title,
      status: document.status,
      failure_reason: document.failure_reason,
      size_bytes: document.size_bytes,
      created_at: document.created_at,
      status_changed_at: document.status_changed_at,
      retryable: this.isRetryable(document),
    }
  }

  private async refuseDuplicate(fingerprint: string, replacing?: string): Promise<void> {
    const where = replacing === undefined ? { fingerprint } : { fingerprint, id: Not(replacing) }
    const duplicate = await this.documents().findOneBy(where)
    if (duplicate !== null) {
      throw Refusal.duplicate(existing(duplicate))
    }
  }

  private async hold(prepared: PreparedUpload, replaces: string | null): Promise<PendingUpload> {
    const expiresAt = new Date(Date.now() + PENDING_UPLOAD_LIFETIME_MS)
    const pending: CachedPendingUpload = {
      id: randomUUID(),
      file_name: prepared.fileName,
      text: prepared.text,
      size_bytes: prepared.sizeBytes,
      replaces_document_id: replaces,
      expires_at: expiresAt.toISOString(),
      scripts: prepared.scripts,
    }
    await this.cache.set(pendingUploadKey(pending.id), pending, PENDING_UPLOAD_LIFETIME_MS)
    // The cache drops a write while Redis is unreachable: the user would confirm nothing.
    if ((await this.cache.get(pendingUploadKey(pending.id))) === undefined) {
      throw Refusal.databaseError()
    }
    return {
      id: pending.id,
      file_name: pending.file_name,
      expires_at: expiresAt,
      replaces_document_id: replaces,
      scripts: prepared.scripts,
      message: confirmationMessage(prepared.scripts),
    }
  }

  /** Leave a tombstone of the Pending Upload until it would have expired. */
  private async answer(pending: CachedPendingUpload): Promise<void> {
    const remaining = Math.max(1, new Date(pending.expires_at).getTime() - Date.now())
    await this.cache.set(pendingUploadKey(pending.id), { id: pending.id, expires_at: pending.expires_at, answered: true }, remaining)
  }

  /**
   * Insert the Document (after deleting the one it replaces) and commit, then queue its ingest
   * job. A concurrent upload of the same content waits on the unique Fingerprint: once that one
   * commits, this insert fails and the upload is a Duplicate (FM-07).
   */
  private async store(prepared: PreparedUpload, replaces: string | null): Promise<DocumentSummary> {
    const now = new Date()
    const document: DocumentEntity = {
      id: randomUUID(),
      file_name: prepared.fileName,
      title: prepared.title,
      content: prepared.frontMatter.body,
      front_matter: prepared.frontMatter.data,
      size_bytes: prepared.sizeBytes,
      fingerprint: prepared.fingerprint,
      fingerprint_version: FINGERPRINT_VERSION,
      status: 'pending',
      failure_reason: null,
      ingest_attempts: 0,
      status_changed_at: now,
      created_at: now,
    }
    try {
      await this.dataSource.transaction(async (manager) => {
        if (replaces !== null) {
          await this.deleteIn(manager, replaces)
        }
        await manager
          .getRepository(DocumentEntity)
          // The front matter is any JSON object: TypeORM's partial type cannot express it.
          .insert(document as QueryDeepPartialEntity<DocumentEntity>)
          .catch((error: unknown) => {
            throw isUniqueViolation(error) ? new FingerprintTaken() : error
          })
      })
    } catch (error) {
      if (error instanceof FingerprintTaken) {
        await this.refuseDuplicate(prepared.fingerprint)
      }
      throw error
    }
    await this.publish(document)
    return this.summary(document)
  }

  /** Queue the Document's ingest job; if Redis does not take it, fail the Document (FM-16). */
  private async publish(document: DocumentEntity): Promise<void> {
    try {
      await this.ingestQueue.publish(document.id)
    } catch (error) {
      this.logger.error(error)
      const failed = { status: 'failed' as const, failure_reason: NOT_QUEUED_REASON, status_changed_at: new Date() }
      try {
        await this.documents().update({ id: document.id, status: 'pending' }, failed)
      } catch (failure) {
        // The Document stays pending: once stuck, the user can retry it.
        this.logger.error(failure)
      }
      throw Refusal.ingestNotQueued()
    }
  }

  /** Reset a Document for a new ingestion: what Retry does. */
  private async reset(manager: EntityManager, document: DocumentEntity): Promise<DocumentEntity> {
    const reset = { status: 'pending' as const, failure_reason: null, ingest_attempts: 0, status_changed_at: new Date() }
    await manager.getRepository(DocumentEntity).update({ id: document.id }, reset)
    return Object.assign(document, reset)
  }

  /** Delete a Document and everything derived from it; `false` if it does not exist. */
  private async deleteIn(manager: EntityManager, documentId: string): Promise<boolean> {
    const documents = manager.getRepository(DocumentEntity)
    const locked = await documents.findOne({ where: { id: documentId }, lock: { mode: 'pessimistic_write' } })
    if (locked === null) {
      return false
    }
    await manager.getRepository(CitationEntity).update(
      { document_id: documentId },
      { document_id: null, excerpt: null, heading_path: null, document_deleted_at: new Date() },
    )
    await manager.getRepository(ChunkEntity).delete({ document_id: documentId })
    await documents.delete({ id: documentId })
    return true
  }
}
