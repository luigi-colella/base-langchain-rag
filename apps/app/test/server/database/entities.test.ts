import { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { ENTITIES } from '../../../src/server/database/entities/index.js'

/** The entities' metadata, built as at start but without connecting. */
async function metadata() {
  const dataSource = new DataSource({ type: 'postgres', entities: ENTITIES })
  await (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas()
  return dataSource.entityMetadatas
}

describe('entities', () => {
  it('map the tables of the migration', async () => {
    const tables = Object.fromEntries(
      (await metadata()).map((entity) => [entity.tableName, entity.columns.map((column) => column.databaseName).sort()]),
    )
    expect(tables).toEqual({
      documents: [
        'content',
        'created_at',
        'failure_reason',
        'file_name',
        'fingerprint',
        'fingerprint_version',
        'front_matter',
        'id',
        'ingest_attempts',
        'size_bytes',
        'status',
        'status_changed_at',
        'title',
      ],
      chunks: ['content', 'document_id', 'embedding', 'heading_path', 'id', 'position'],
      conversations: ['created_at', 'deleted_at', 'id', 'title'],
      messages: ['answer_status', 'content', 'conversation_id', 'created_at', 'id', 'kind', 'model_name'],
      citations: [
        'chunk_id',
        'document_deleted_at',
        'document_id',
        'excerpt',
        'heading_path',
        'id',
        'marker',
        'message_id',
      ],
    })
  })

  it('relate messages, Citations and Chunks to their owners', async () => {
    const relations = (await metadata()).flatMap((entity) =>
      entity.relations.map((relation) => `${entity.tableName}.${relation.propertyName} -> ${relation.inverseEntityMetadata.tableName}`),
    )
    expect(relations.sort()).toEqual([
      'chunks.document -> documents',
      'citations.document -> documents',
      'citations.message -> messages',
      'messages.citations -> citations',
      'messages.conversation -> conversations',
    ])
  })
})
