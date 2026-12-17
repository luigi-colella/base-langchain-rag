/** FM-31 (chat routes): Questions and event streams count against the per-IP `api` limit only. */
import request from 'supertest'
import { of } from 'rxjs'
import { afterEach, describe, expect, it } from 'vitest'
import { apiApp } from '../server/api/api-app.js'

const CONVERSATION_ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'

describe('FM-31: per-IP rate limit exceeded on the chat routes', () => {
  let api: Awaited<ReturnType<typeof apiApp>> | undefined

  afterEach(async () => {
    await api?.app.close()
  })

  it('refuses a Question over the api limit with 429, a message and Retry-After', async () => {
    api = await apiApp({ RATE_LIMIT_API: '2/minute', RATE_LIMIT_UPLOADS: '1/minute' })
    api.chat.ask.mockResolvedValue({ run_id: 'r', question_id: 'q', answer_id: 'a' })
    api.chat.events.mockResolvedValue(of())
    await request(api.server).get(`/api/conversations/${CONVERSATION_ID}/events`).expect(200)
    await request(api.server).post(`/api/conversations/${CONVERSATION_ID}/questions`).send({ question: 'Why?' }).expect(202)
    const response = await request(api.server)
      .post(`/api/conversations/${CONVERSATION_ID}/questions`)
      .send({ question: 'Why?' })
      .expect(429)
    expect(response.body).toEqual({ code: 'rate_limited', message: 'Too many requests. Please wait 60 seconds and try again.' })
    expect(response.headers['retry-after']).toBe('60')
  })
})
