/**
 * A PostgreSQL with pgvector and the migrated schema: a `pgvector/pgvector:pg17` container, or the
 * server named by `TEST_POSTGRES_URL` (a database the tests may empty).
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'
import { DataSource } from 'typeorm'
import { MIGRATIONS } from '../../src/server/database/database.options.js'
import { ENTITIES } from '../../src/server/database/entities/index.js'

export interface TestDatabase {
  dataSource: DataSource
  stop: () => Promise<void>
}

export async function startDatabase(): Promise<TestDatabase> {
  let container: StartedPostgreSqlContainer | undefined
  let url = process.env.TEST_POSTGRES_URL
  if (url === undefined || url === '') {
    container = await new PostgreSqlContainer('pgvector/pgvector:pg17').start()
    url = container.getConnectionUri()
  }
  const dataSource = new DataSource({ type: 'postgres', url, entities: ENTITIES, migrations: MIGRATIONS })
  await dataSource.initialize()
  await dataSource.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await dataSource.runMigrations()
  return {
    dataSource,
    stop: async () => {
      await dataSource.destroy()
      await container?.stop()
    },
  }
}

/** Empty every table. */
export async function truncate(dataSource: DataSource): Promise<void> {
  await dataSource.query('TRUNCATE citations, messages, conversations, chunks, documents')
}

/** A Document with the given status, and its Chunks with their embeddings. */
export async function insertDocument(
  dataSource: DataSource,
  document: { id: string; title: string; status?: string; fingerprint: string },
  chunks: { id: string; content: string; heading_path?: string; embedding: number[] }[],
): Promise<void> {
  await dataSource.query(
    `INSERT INTO documents (id, file_name, title, content, size_bytes, fingerprint, fingerprint_version, status)
     VALUES ($1, $2, $3, $4, 10, $5, 1, $6)`,
    [document.id, `${document.title}.md`, document.title, 'text', document.fingerprint, document.status ?? 'indexed'],
  )
  for (const [position, chunk] of chunks.entries()) {
    await dataSource.query(
      `INSERT INTO chunks (id, document_id, position, heading_path, content, embedding) VALUES ($1, $2, $3, $4, $5, $6)`,
      [chunk.id, document.id, position, chunk.heading_path ?? '# Guide', chunk.content, JSON.stringify(chunk.embedding)],
    )
  }
}
