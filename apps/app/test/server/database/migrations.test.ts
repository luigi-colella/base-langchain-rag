import type { QueryRunner } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { InitialSchema1797379200000 } from '../../../src/server/database/migrations/1797379200000-initial-schema.js'

function recorder() {
  const queries: string[] = []
  const runner = { query: (sql: string) => Promise.resolve(queries.push(sql.replace(/\s+/g, ' ').trim())) }
  return { queries, runner: runner as unknown as QueryRunner }
}

describe('InitialSchema', () => {
  it('creates the tables, with the vector and full-text indexes of the Chunks', async () => {
    const { queries, runner } = recorder()
    await new InitialSchema1797379200000().up(runner)
    expect(queries[0]).toBe('CREATE EXTENSION IF NOT EXISTS vector')
    const tables = queries.flatMap((sql) => /^CREATE TABLE (\w+)/.exec(sql)?.[1] ?? [])
    expect(tables).toEqual(['documents', 'chunks', 'conversations', 'messages', 'citations'])
    expect(queries.join('\n')).toContain(
      "content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED",
    )
    expect(queries).toContain('CREATE INDEX ix_chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops)')
    expect(queries).toContain('CREATE INDEX ix_chunks_content_tsv ON chunks USING gin (content_tsv)')
  })

  it('drops the tables in reverse order', async () => {
    const { queries, runner } = recorder()
    await new InitialSchema1797379200000().down(runner)
    expect(queries).toEqual([
      'DROP TABLE citations',
      'DROP TABLE messages',
      'DROP TABLE conversations',
      'DROP TABLE chunks',
      'DROP TABLE documents',
    ])
  })
})
