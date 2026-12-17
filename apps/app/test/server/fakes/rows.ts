/** Rows written straight into the fake database, as earlier operations would have left them. */
import { randomUUID } from 'node:crypto'
import { ChunkEntity } from '../../../src/server/database/entities/chunk.entity.js'
import { CitationEntity } from '../../../src/server/database/entities/citation.entity.js'
import { DocumentEntity } from '../../../src/server/database/entities/document.entity.js'
import { fingerprint } from '../../../src/server/markdown/fingerprint.js'
import type { FakeDatabase } from './database.js'

export function insertDocument(database: FakeDatabase, values: Partial<DocumentEntity> = {}): DocumentEntity {
  const content = values.content ?? '# Guide\n\nFirst part.\n\n## More\n\nSecond part.'
  const now = new Date()
  const document: DocumentEntity = {
    id: randomUUID(),
    file_name: 'guide.md',
    title: 'guide.md',
    content,
    front_matter: null,
    size_bytes: content.length,
    fingerprint: fingerprint(content),
    fingerprint_version: 1,
    status: 'pending',
    failure_reason: null,
    ingest_attempts: 0,
    status_changed_at: now,
    created_at: now,
    ...values,
  }
  database.rows(DocumentEntity).push(document)
  return document
}

export function insertChunk(database: FakeDatabase, documentId: string, content = 'First part.'): Omit<ChunkEntity, 'document'> {
  const chunk = { id: randomUUID(), document_id: documentId, position: 0, heading_path: 'Guide', content, embedding: '[0]' }
  database.rows(ChunkEntity).push(chunk)
  return chunk
}

/** A Citation of the Document by an Answer. */
export function insertCitation(database: FakeDatabase, documentId: string, messageId: string = randomUUID()): CitationEntity {
  const citation: CitationEntity = {
    id: randomUUID(),
    message_id: messageId,
    marker: 1,
    document_id: documentId,
    chunk_id: randomUUID(),
    excerpt: 'excerpt',
    heading_path: 'Heading',
    document_deleted_at: null,
  }
  database.rows(CitationEntity).push(citation)
  return citation
}
