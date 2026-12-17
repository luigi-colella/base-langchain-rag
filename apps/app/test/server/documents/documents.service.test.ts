/** The Library's operations beyond the failure modes, through the API, on in-memory fakes. */
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DocumentEntity } from '../../../src/server/database/entities/document.entity.js'
import { NOT_QUEUED_REASON } from '../../../src/server/ingestion/failures.js'
import { type LibraryApp, libraryApp } from '../fakes/library-app.js'
import { insertCitation, insertDocument } from '../fakes/rows.js'

let library: LibraryApp

beforeEach(async () => {
  library = await libraryApp()
})

afterEach(async () => {
  await library.app.close()
})

interface Summary {
  id: string
  status: string
  retryable: boolean
}

describe('list and get', () => {
  it('lists the Documents newest first, marking the stuck ones retryable', async () => {
    const old = insertDocument(library.database, { content: 'old', created_at: new Date(1000), status_changed_at: new Date(1000) })
    const recent = insertDocument(library.database, { content: 'recent', created_at: new Date() })
    const indexed = insertDocument(library.database, { content: 'indexed', created_at: new Date(500), status: 'indexed' })
    const listed = (await library.get('/documents')).body as Summary[]
    expect(listed.map((document) => [document.id, document.retryable])).toEqual([
      [recent.id, false],
      [old.id, true],
      [indexed.id, false],
    ])
  })

  it('counts the Answers that cite a Document', async () => {
    const document = insertDocument(library.database)
    const message = randomUUID()
    insertCitation(library.database, document.id, message)
    insertCitation(library.database, document.id, message)
    insertCitation(library.database, document.id)
    const details = (await library.get(`/documents/${document.id}`)).body as { citing_answers: number; content: string }
    expect(details).toMatchObject({ citing_answers: 2, content: document.content })
  })

  it('answers 404 for a Document that does not exist', async () => {
    expect((await library.get(`/documents/${randomUUID()}`)).body).toMatchObject({ code: 'document_not_found' })
  })
})

describe('same name', () => {
  it('asks whether to replace a Document with the same name, unless both are kept', async () => {
    const first = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary & { created_at: string }
    const refused = await library.upload('guide.md', '# Guide\n\nTwo.\n')
    const kept = await library.upload('guide.md', '# Guide\n\nTwo.\n', true)
    expect(refused.status).toBe(409)
    expect(refused.body).toEqual({
      code: 'name_conflict',
      message: 'A document named guide.md already exists. Replace it?',
      document: { id: first.id, title: 'guide.md', uploaded_at: first.created_at },
    })
    expect(kept.status).toBe(201)
  })
})

describe('replace', () => {
  it('deletes the Document and stores the file in its place', async () => {
    const original = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary
    const replaced = await library.replace(original.id, 'guide.md', '# Guide\n\nTwo.\n')
    expect(replaced.status).toBe(201)
    expect(library.database.rows(DocumentEntity).map((document) => document.id)).toEqual([(replaced.body as Summary).id])
  })

  it('accepts the same content as the Document it replaces', async () => {
    const original = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary
    expect((await library.replace(original.id, 'guide.md', '# Guide\n\nOne.\n')).status).toBe(201)
  })

  it('refuses the content of another Document', async () => {
    const original = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary
    await library.upload('other.md', '# Other\n')
    expect((await library.replace(original.id, 'guide.md', '# Other\n')).body).toMatchObject({ code: 'duplicate' })
  })

  it('asks to confirm the scripts, then replaces the Document', async () => {
    const original = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary
    const pending = await library.replace(original.id, 'guide.md', '# Guide\n\n<script>x</script>\n')
    expect(pending.status).toBe(202)
    expect(pending.body).toMatchObject({ replaces_document_id: original.id })
    expect(library.database.rows(DocumentEntity)).toHaveLength(1)
    const confirmed = await library.post(`/pending-uploads/${(pending.body as { id: string }).id}/confirm`)
    expect(library.database.rows(DocumentEntity).map((document) => document.id)).toEqual([(confirmed.body as Summary).id])
  })

  it('stores a confirmed replacement whose Document was deleted meanwhile', async () => {
    const original = (await library.upload('guide.md', '# Guide\n\nOne.\n')).body as Summary
    const pending = (await library.replace(original.id, 'guide.md', '# Guide\n\n<script>x</script>\n')).body as { id: string }
    await library.delete(`/documents/${original.id}`).expect(204)
    expect((await library.post(`/pending-uploads/${pending.id}/confirm`)).status).toBe(201)
  })

  it('answers 404 for a Document that does not exist', async () => {
    expect((await library.replace(randomUUID(), 'guide.md', '# Guide\n')).body).toMatchObject({ code: 'document_not_found' })
  })
})

describe('delete', () => {
  it('answers 404 for a Document that does not exist', async () => {
    expect((await library.delete(`/documents/${randomUUID()}`)).status).toBe(404)
  })
})

describe('retry', () => {
  it('queues a failed Document again', async () => {
    const document = insertDocument(library.database, { status: 'failed', failure_reason: 'x', ingest_attempts: 5 })
    const retried = await library.post(`/documents/${document.id}/retry`)
    expect(retried.body).toMatchObject({ id: document.id, status: 'pending', failure_reason: null, retryable: false })
    expect(library.database.rows(DocumentEntity)[0]).toMatchObject({ status: 'pending', ingest_attempts: 0 })
    expect(library.queue.added).toEqual([
      {
        name: 'ingest',
        data: { document_id: document.id },
        options: { jobId: document.id, attempts: 5, backoff: { type: 'ingest' }, removeOnComplete: true, removeOnFail: true },
      },
    ])
  })

  it('queues a stuck Document again', async () => {
    const document = insertDocument(library.database, { status: 'processing', status_changed_at: new Date(0) })
    expect((await library.post(`/documents/${document.id}/retry`)).status).toBe(200)
  })

  it('refuses a Document that is neither failed nor stuck', async () => {
    const document = insertDocument(library.database, { status: 'processing' })
    const refused = await library.post(`/documents/${document.id}/retry`)
    expect(refused.status).toBe(409)
    expect((refused.body as { code: string }).code).toBe('not_retryable')
  })

  it('answers 404 for a Document that does not exist', async () => {
    expect((await library.post(`/documents/${randomUUID()}/retry`)).status).toBe(404)
  })

  it('queues every failed Document again', async () => {
    const failed = insertDocument(library.database, { content: 'a', status: 'failed', failure_reason: 'x' })
    insertDocument(library.database, { content: 'b', status: 'indexed' })
    const retried = await library.post('/documents/retry-failed')
    expect(retried.body).toEqual({ document_ids: [failed.id] })
    expect(library.queue.documentIds()).toEqual([failed.id])
  })
})

describe('storing', () => {
  it('answers a database error of the insert as such', async () => {
    library.database.fail({ operation: 'insert', entity: DocumentEntity, error: new Error('connection lost') })
    expect((await library.upload('guide.md', '# Guide\n')).status).toBe(500)
  })

  it('still refuses the upload when the Document cannot be failed after the queue refused its job', async () => {
    library.queue.error = new Error('Connection is closed.')
    library.database.fail({ operation: 'update', entity: DocumentEntity, error: new Error('connection lost') })
    const uploaded = await library.upload('guide.md', '# Guide\n')
    expect(uploaded.body).toMatchObject({ code: 'ingest_not_queued' })
    expect(library.database.rows(DocumentEntity)[0]?.status).toBe('pending')
    expect(NOT_QUEUED_REASON).toContain('Retry')
  })
})

describe('Pending Uploads', () => {
  it('refuses the upload when the cache drops the Pending Upload', async () => {
    library.cache.set = <T>(_key: string, value: T) => Promise.resolve(value)
    const refused = await library.upload('page.md', '# Page\n\n<script>x</script>\n')
    expect(refused.status).toBe(503)
    expect((refused.body as { code: string }).code).toBe('database_error')
  })
})
