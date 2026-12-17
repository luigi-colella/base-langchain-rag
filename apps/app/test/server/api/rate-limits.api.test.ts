import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { apiApp } from './api-app.js'

describe('FM-31: per-IP rate limit exceeded', () => {
  let api: Awaited<ReturnType<typeof apiApp>> | undefined

  afterEach(async () => {
    await api?.app.close()
  })

  it('refuses the request over the api limit with 429, a message and Retry-After', async () => {
    api = await apiApp({ RATE_LIMIT_API: '2/minute' })
    api.documents.list.mockResolvedValue([])
    await request(api.server).get('/api/documents').expect(200)
    await request(api.server).get('/api/conversations').expect(200)
    const response = await request(api.server).get('/api/documents').expect(429)
    expect(response.body).toEqual({ code: 'rate_limited', message: 'Too many requests. Please wait 60 seconds and try again.' })
    expect(response.headers['retry-after']).toBe('60')
  })

  it('counts only uploads, confirmations and retries against the uploads limit', async () => {
    api = await apiApp({ RATE_LIMIT_UPLOADS: '1/minute' })
    api.documents.list.mockResolvedValue([])
    api.documents.retryAllFailed.mockResolvedValue([])
    await request(api.server).post('/api/documents/retry-failed').expect(200)
    await request(api.server).get('/api/documents').expect(200)
    await request(api.server).get('/api/documents').expect(200)
    const response = await request(api.server).post('/api/documents/retry-failed').expect(429)
    expect(response.body).toMatchObject({ code: 'rate_limited' })
  })
})
