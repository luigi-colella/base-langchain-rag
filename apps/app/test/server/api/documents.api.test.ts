import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Refusal } from '../../../src/server/common/api-error.js'
import { MAX_FILE_BYTES } from '../../../src/server/documents/markdown-file.pipe.js'
import { apiApp } from './api-app.js'

const DOCUMENT_ID = '4f1c3b5e-2d6a-4c8b-9e7f-1a2b3c4d5e6f'
const CHUNK_ID = '0b8e6c1d-7f2a-4e3b-8c9d-5a6b7c8d9e0f'
const PENDING_UPLOAD_ID = '9d8c7b6a-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

const summary = {
  id: DOCUMENT_ID,
  file_name: 'guide.md',
  title: 'Guide',
  status: 'pending',
  failure_reason: null,
  size_bytes: 12,
  created_at: '2026-12-16T10:00:00.000Z',
  status_changed_at: '2026-12-16T10:00:00.000Z',
  retryable: false,
}

const pendingUpload = {
  id: PENDING_UPLOAD_ID,
  file_name: 'guide.md',
  expires_at: '2026-12-16T11:00:00.000Z',
  replaces_document_id: null,
  scripts: [{ start_line: 3, end_line: 5, closed: true }],
  message: 'This file contains 1 <script> element (lines 3-5). Confirm to remove it and upload the file.',
}

describe('documents API', () => {
  let api: Awaited<ReturnType<typeof apiApp>>

  beforeEach(async () => {
    api = await apiApp()
  })

  afterEach(async () => {
    await api.app.close()
  })

  it('lists the Documents', async () => {
    api.documents.list.mockResolvedValue([summary])
    await request(api.server).get('/api/documents').expect(200, [summary])
  })

  describe('upload', () => {
    it('answers 201 with the new Document', async () => {
      api.documents.upload.mockResolvedValue({ kind: 'created', document: summary })
      await request(api.server)
        .post('/api/documents')
        .attach('file', Buffer.from('# Guide\n'), 'docs\\guide.md')
        .expect(201, summary)
      expect(api.documents.upload).toHaveBeenCalledWith({ fileName: 'guide.md', data: Buffer.from('# Guide\n') }, false)
    })

    it('answers 202 with the Pending Upload to confirm', async () => {
      api.documents.upload.mockResolvedValue({ kind: 'pending', pendingUpload })
      await request(api.server)
        .post('/api/documents')
        .attach('file', Buffer.from('<script>x</script>'), 'guide.MARKDOWN')
        .expect(202, pendingUpload)
    })

    it.each([
      ['true', true],
      ['false', false],
    ])('reads keep_both=%s', async (value, expected) => {
      api.documents.upload.mockResolvedValue({ kind: 'created', document: summary })
      await request(api.server)
        .post('/api/documents')
        .field('keep_both', value)
        .attach('file', Buffer.from('# Guide\n'), 'guide.md')
        .expect(201)
      expect(api.documents.upload).toHaveBeenCalledWith(expect.anything(), expected)
    })

    it('refuses a keep_both that is not a boolean', async () => {
      await request(api.server)
        .post('/api/documents')
        .field('keep_both', 'sometimes')
        .attach('file', Buffer.from('# Guide\n'), 'guide.md')
        .expect(422, { code: 'invalid_argument', message: 'keep_both must be a boolean value' })
    })

    it('FM-01: refuses a file that is not Markdown', async () => {
      await request(api.server)
        .post('/api/documents')
        .attach('file', Buffer.from('text'), 'notes.txt')
        .expect(422, { code: 'not_markdown', message: 'Not a Markdown file' })
      expect(api.documents.upload).not.toHaveBeenCalled()
    })

    it.each([MAX_FILE_BYTES + 1, MAX_FILE_BYTES + 2])('FM-02: refuses a file of %i bytes', async (size) => {
      await request(api.server)
        .post('/api/documents')
        .attach('file', Buffer.alloc(size, 'a'), 'big.md')
        .expect(413, { code: 'too_large', message: 'File exceeds 5 MB' })
      expect(api.documents.upload).not.toHaveBeenCalled()
    })

    it('accepts a file of exactly 5 MB', async () => {
      api.documents.upload.mockResolvedValue({ kind: 'created', document: summary })
      await request(api.server).post('/api/documents').attach('file', Buffer.alloc(MAX_FILE_BYTES, 'a'), 'big.md').expect(201)
    })

    it('refuses a request without a file', async () => {
      await request(api.server)
        .post('/api/documents')
        .field('keep_both', 'true')
        .expect(422, { code: 'invalid_argument', message: 'File is required' })
    })

    it('answers a refusal of the Library with its body', async () => {
      const document = { id: DOCUMENT_ID, title: 'Guide', uploaded_at: new Date('2026-12-01T10:00:00Z') }
      api.documents.upload.mockRejectedValue(Refusal.nameConflict('guide.md', document))
      await request(api.server)
        .post('/api/documents')
        .attach('file', Buffer.from('# Guide\n'), 'guide.md')
        .expect(409, {
          code: 'name_conflict',
          message: 'A document named guide.md already exists. Replace it?',
          document: { id: DOCUMENT_ID, title: 'Guide', uploaded_at: '2026-12-01T10:00:00.000Z' },
        })
    })
  })

  it('returns a Document with its text', async () => {
    const details = { ...summary, content: '# Guide\n', front_matter: null, citing_answers: 0 }
    api.documents.get.mockResolvedValue(details)
    await request(api.server).get(`/api/documents/${DOCUMENT_ID}`).expect(200, details)
    expect(api.documents.get).toHaveBeenCalledWith(DOCUMENT_ID)
  })

  it('refuses an id that is not a UUID', async () => {
    await request(api.server)
      .get('/api/documents/42')
      .expect(422, { code: 'invalid_argument', message: 'document_id must be a UUID' })
  })

  it('answers 404 for a Document that does not exist', async () => {
    api.documents.get.mockRejectedValue(Refusal.documentNotFound())
    await request(api.server).get(`/api/documents/${DOCUMENT_ID}`).expect(404, {
      code: 'document_not_found',
      message: 'This document does not exist. It may have been deleted.',
    })
  })

  it('deletes a Document', async () => {
    api.documents.delete.mockResolvedValue(undefined)
    await request(api.server).delete(`/api/documents/${DOCUMENT_ID}`).expect(204)
    expect(api.documents.delete).toHaveBeenCalledWith(DOCUMENT_ID)
  })

  it.each([
    ['created', { kind: 'created', document: summary }, 201, summary],
    ['pending', { kind: 'pending', pendingUpload }, 202, pendingUpload],
  ])('replaces a Document (%s)', async (_name, outcome, status, body) => {
    api.documents.replace.mockResolvedValue(outcome)
    await request(api.server)
      .post(`/api/documents/${DOCUMENT_ID}/replace`)
      .attach('file', Buffer.from('# Guide\n'), 'guide.md')
      .expect(status, body)
    expect(api.documents.replace).toHaveBeenCalledWith(DOCUMENT_ID, { fileName: 'guide.md', data: Buffer.from('# Guide\n') })
  })

  it('retries a Document', async () => {
    api.documents.retry.mockResolvedValue(summary)
    await request(api.server).post(`/api/documents/${DOCUMENT_ID}/retry`).expect(200, summary)
  })

  it('retries every failed Document', async () => {
    api.documents.retryAllFailed.mockResolvedValue([DOCUMENT_ID])
    await request(api.server).post('/api/documents/retry-failed').expect(200, { document_ids: [DOCUMENT_ID] })
  })

  it('returns a passage', async () => {
    const passage = { chunk_id: CHUNK_ID, heading_path: 'Guide', start: 0, end: 7 }
    api.documents.passage.mockResolvedValue(passage)
    await request(api.server).get(`/api/documents/${DOCUMENT_ID}/passages/${CHUNK_ID}`).expect(200, passage)
    expect(api.documents.passage).toHaveBeenCalledWith(DOCUMENT_ID, CHUNK_ID)
  })

  it('confirms a Pending Upload', async () => {
    api.documents.confirm.mockResolvedValue(summary)
    await request(api.server).post(`/api/pending-uploads/${PENDING_UPLOAD_ID}/confirm`).expect(201, summary)
    expect(api.documents.confirm).toHaveBeenCalledWith(PENDING_UPLOAD_ID)
  })

  it('cancels a Pending Upload', async () => {
    api.documents.cancel.mockResolvedValue(undefined)
    await request(api.server).delete(`/api/pending-uploads/${PENDING_UPLOAD_ID}`).expect(204)
  })

  it('answers an unknown route with not_found', async () => {
    await request(api.server).get('/api/nothing').expect(404, { code: 'not_found', message: 'Cannot GET /api/nothing' })
  })

  it('answers with an X-Request-ID', async () => {
    api.documents.list.mockResolvedValue([])
    const response = await request(api.server).get('/api/documents').set('X-Request-ID', 'req-1').expect(200)
    expect(response.headers['x-request-id']).toBe('req-1')
    expect(response.headers).not.toHaveProperty('x-powered-by')
  })
})
