/** The integration PostgreSQL (test/integration/services.ts) with a freshly migrated schema. */
import { DataSource } from 'typeorm'
import { inject } from 'vitest'
import { MIGRATIONS } from '../../src/server/database/database.options.js'
import { ENTITIES } from '../../src/server/database/entities/index.js'

export interface TestDatabase {
  dataSource: DataSource
  stop: () => Promise<void>
}

export async function startDatabase(): Promise<TestDatabase> {
  const services = inject('services')
  const dataSource = new DataSource({
    type: 'postgres',
    host: services.POSTGRES_HOST,
    port: Number(services.POSTGRES_PORT),
    username: services.POSTGRES_USER,
    password: services.POSTGRES_PASSWORD,
    database: services.POSTGRES_DB,
    entities: ENTITIES,
    migrations: MIGRATIONS,
  })
  await dataSource.initialize()
  await dataSource.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await dataSource.runMigrations()
  return {
    dataSource,
    stop: async () => {
      await dataSource.destroy()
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
