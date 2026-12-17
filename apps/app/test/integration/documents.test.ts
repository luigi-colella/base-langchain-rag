/** The Library and the ingestion against PostgreSQL (pgvector) and Redis, through the API. */
import type { Embeddings } from '@langchain/core/embeddings'
import { SyntheticEmbeddings } from '@langchain/core/utils/testing'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { EXHAUSTED_REASON } from '../../src/server/ingestion/failures.js'
import { type IntegrationApp, integrationApp } from './app.js'

const GUIDE = '---\ntitle: The Guide\n---\n# Guide\n\nFirst part.\n\n## More\n\nSecond part.\n'

let api: IntegrationApp | undefined

afterEach(async () => {
  await api?.app.close()
  api = undefined
})

interface Summary {
  id: string
  status: string
  created_at: string
}

describe('upload and ingestion', () => {
  it('indexes an uploaded Document into chunks with embeddings and full-text vectors', async () => {
    api = await integrationApp()
    const uploaded = await api.upload('guide.md', GUIDE)
    expect(uploaded.status).toBe(201)
    const { id, created_at: createdAt } = uploaded.body as Summary
    expect(await api.statusOf(id)).toEqual({ status: 'indexed', failure_reason: null, ingest_attempts: 1 })
    const chunks = await api.dataSource.query<
      { id: string; position: number; heading_path: string; content: string; dims: number; tsv: string }[]
    >(
      'SELECT id, position, heading_path, content, vector_dims(embedding) AS dims, content_tsv::text AS tsv FROM chunks WHERE document_id = $1 ORDER BY position',
      [id],
    )
    expect(chunks.map((chunk) => [chunk.position, chunk.heading_path, chunk.content, chunk.dims])).toEqual([
      [0, 'Guide', 'First part.', 768],
      [1, 'Guide › More', 'Second part.', 768],
    ])
    expect(chunks[1]?.tsv).toBe("'part':2 'second':1")
    const details = await api.get(`/documents/${id}`)
    expect(details.body).toMatchObject({ title: 'The Guide', front_matter: { title: 'The Guide' }, created_at: createdAt })
    const passage = await api.get(`/documents/${id}/passages/${String(chunks[1]?.id)}`)
    expect(passage.body).toEqual({ chunk_id: chunks[1]?.id, heading_path: 'Guide › More', start: 31, end: 43 })
  })

  it('FM-07: accepts exactly one of two concurrent identical uploads', async () => {
    api = await integrationApp()
    const responses = await Promise.all([api.upload('first.md', GUIDE), api.upload('second.md', GUIDE)])
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
    expect((await api.dataSource.query('SELECT count(*)::int AS count FROM documents')) as unknown).toEqual([{ count: 1 }])
  })

  it('keeps a Pending Upload in Redis until it is confirmed', async () => {
    api = await integrationApp()
    const pending = await api.upload('page.md', '# Page\n\n<script>x()</script>\n\nText.\n')
    expect(pending.status).toBe(202)
    const confirmed = await api.post(`/pending-uploads/${(pending.body as { id: string }).id}/confirm`)
    expect(confirmed.status).toBe(201)
    expect((await api.post(`/pending-uploads/${(pending.body as { id: string }).id}/confirm`)).status).toBe(404)
    expect((await api.post(`/pending-uploads/${randomUUID()}/confirm`)).status).toBe(410)
  })

  it('replaces a Document in one transaction', async () => {
    api = await integrationApp()
    const original = (await api.upload('guide.md', GUIDE)).body as Summary
    await api.statusOf(original.id)
    const replaced = await api.post(`/documents/${original.id}/replace`).attach('file', Buffer.from('# Guide\n\nNew.\n'), 'guide.md')
    expect(replaced.status).toBe(201)
    expect(await api.statusOf((replaced.body as Summary).id)).toMatchObject({ status: 'indexed' })
    expect((await api.dataSource.query('SELECT count(*)::int AS count FROM chunks')) as unknown).toEqual([{ count: 1 }])
  })
})

describe('deletion', () => {
  async function cite(app: IntegrationApp, documentId: string): Promise<void> {
    await app.dataSource.query(`INSERT INTO conversations (id, title) VALUES ('11111111-1111-4111-8111-111111111111', 'c')`)
    await app.dataSource.query(
      `INSERT INTO messages (id, conversation_id, kind, content, answer_status)
       VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'answer', 'a', 'supported')`,
    )
    await app.dataSource.query(
      `INSERT INTO citations (id, message_id, marker, document_id, excerpt, heading_path)
       VALUES ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 1, $1, 'excerpt', 'Heading')`,
      [documentId],
    )
  }

  it('deletes the Document and its Chunks and clears the excerpts of its Citations', async () => {
    api = await integrationApp()
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    await api.statusOf(id)
    await cite(api, id)
    expect((await api.get(`/documents/${id}`)).body).toMatchObject({ citing_answers: 1 })
    await api.delete(`/documents/${id}`).expect(204)
    expect((await api.dataSource.query('SELECT count(*)::int AS count FROM chunks')) as unknown).toEqual([{ count: 0 }])
    const [citation] = await api.dataSource.query<Record<string, unknown>[]>('SELECT document_id, excerpt, document_deleted_at FROM citations')
    expect(citation).toMatchObject({ document_id: null, excerpt: null })
    expect(citation?.document_deleted_at).toBeInstanceOf(Date)
  })

  it('FM-30: rolls the whole deletion back when a step fails', async () => {
    api = await integrationApp()
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    await api.statusOf(id)
    await cite(api, id)
    await api.dataSource.query(
      `CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused for the test'; END $$`,
    )
    await api.dataSource.query('CREATE TRIGGER refuse_delete BEFORE DELETE ON documents FOR EACH ROW EXECUTE FUNCTION refuse_delete()')
    try {
      const response = await api.delete(`/documents/${id}`)
      expect(response.status).toBe(503)
      expect((response.body as { code: string }).code).toBe('database_error')
      expect((await api.dataSource.query('SELECT excerpt FROM citations')) as unknown).toEqual([{ excerpt: 'excerpt' }])
      expect((await api.dataSource.query('SELECT count(*)::int AS count FROM chunks')) as unknown).toEqual([{ count: 2 }])
    } finally {
      await api.dataSource.query('DROP TRIGGER refuse_delete ON documents')
      await api.dataSource.query('DROP FUNCTION refuse_delete()')
    }
  })
})

/** Embeddings that fail `failures` times with an HTTP `status`, then work. */
function failingEmbeddings(status: number, failures: number): Embeddings {
  const working = new SyntheticEmbeddings({ vectorSize: 768 })
  let left = failures
  return {
    embedDocuments: (texts: string[]) => {
      if (left > 0) {
        left -= 1
        return Promise.reject(Object.assign(new Error(`HTTP ${String(status)}`), { status }))
      }
      return working.embedDocuments(texts)
    },
    embedQuery: (text: string) => working.embedQuery(text),
  } as unknown as Embeddings
}

describe('retries on BullMQ', () => {
  it('FM-13: retries a rate-limited ingestion with backoff, then indexes it', async () => {
    api = await integrationApp({ embeddings: failingEmbeddings(429, 1), settings: { INGEST_MAX_ATTEMPTS: '2' } })
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    expect(await api.statusOf(id, (status) => status === 'indexed')).toMatchObject({ ingest_attempts: 2 })
  })

  it('FM-13 and FM-20: fails the Document once the attempts are used up', async () => {
    api = await integrationApp({ embeddings: failingEmbeddings(503, 10), settings: { INGEST_MAX_ATTEMPTS: '1' } })
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    expect(await api.statusOf(id)).toEqual({ status: 'failed', failure_reason: EXHAUSTED_REASON, ingest_attempts: 1 })
  })

  it('FM-14: fails a Document refused by the embedding service at once', async () => {
    api = await integrationApp({ embeddings: failingEmbeddings(400, 10), settings: { INGEST_MAX_ATTEMPTS: '5' } })
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    expect(await api.statusOf(id)).toEqual({
      status: 'failed',
      failure_reason: 'The embedding service refused this document: HTTP 400',
      ingest_attempts: 1,
    })
  })

  it('queues a failed Document again on Retry', async () => {
    api = await integrationApp({ embeddings: failingEmbeddings(400, 1) })
    const { id } = (await api.upload('guide.md', GUIDE)).body as Summary
    await api.statusOf(id)
    await api.post(`/documents/${id}/retry`).expect(200)
    expect(await api.statusOf(id, (status) => status === 'indexed')).toMatchObject({ ingest_attempts: 1 })
  })
})
