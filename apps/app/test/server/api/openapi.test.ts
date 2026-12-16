import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createOpenApiDocument } from '../../../src/server/openapi/document.js'
import { apiApp } from './api-app.js'

describe('OpenAPI document', () => {
  let api: Awaited<ReturnType<typeof apiApp>>

  beforeAll(async () => {
    api = await apiApp()
  })

  afterAll(async () => {
    await api.app.close()
  })

  it('describes every route of the API contract', () => {
    const document = createOpenApiDocument(api.app)
    expect(document.info).toMatchObject({ title: 'Base LangChain RAG', version: '0.1.0' })
    const routes = Object.entries(document.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    )
    expect(routes.sort()).toEqual(
      [
        'GET /api/documents',
        'POST /api/documents',
        'POST /api/documents/retry-failed',
        'GET /api/documents/{document_id}',
        'DELETE /api/documents/{document_id}',
        'POST /api/documents/{document_id}/replace',
        'POST /api/documents/{document_id}/retry',
        'GET /api/documents/{document_id}/passages/{chunk_id}',
        'POST /api/pending-uploads/{pending_upload_id}/confirm',
        'DELETE /api/pending-uploads/{pending_upload_id}',
        'GET /api/conversations',
        'GET /api/conversations/{conversation_id}',
        'DELETE /api/conversations/{conversation_id}',
        'GET /api/conversations/{conversation_id}/messages',
        'POST /api/conversations/{conversation_id}/questions',
        'GET /api/conversations/{conversation_id}/events',
      ].sort(),
    )
    expect(document.paths['/api/documents']?.get?.operationId).toBe('listDocuments')
  })

  it('describes the events of the stream', () => {
    const document = createOpenApiDocument(api.app)
    const events = document.paths['/api/conversations/{conversation_id}/events']?.get
    expect(events?.responses['200']).toMatchObject({
      content: {
        'text/event-stream': {
          schema: {
            oneOf: ['TokenEvent', 'AnswerEvent', 'StoredEvent', 'ErrorEvent', 'CompletedEvent'].map((name) => ({
              $ref: `#/components/schemas/${name}`,
            })),
          },
        },
      },
    })
    expect(Object.keys(document.components?.schemas ?? {})).toEqual(
      expect.arrayContaining(['TokenEvent', 'AnswerEvent', 'StoredEvent', 'ErrorEvent', 'CompletedEvent', 'ErrorBody']),
    )
  })

  it('is served at /api/openapi.json, with its UI at /api/docs', async () => {
    const response = await request(api.server).get('/api/openapi.json').expect(200)
    expect(response.body).toMatchObject({ info: { title: 'Base LangChain RAG' } })
    await request(api.server).get('/api/docs').expect(200)
  })
})
