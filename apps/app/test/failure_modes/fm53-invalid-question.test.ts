/** FM-53: a Question empty or longer than 2,000 characters is refused; nothing is started or stored. */
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apiApp } from '../server/api/api-app.js'

const CONVERSATION_ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'

describe('FM-53: invalid Question', () => {
  let api: Awaited<ReturnType<typeof apiApp>>

  beforeEach(async () => {
    api = await apiApp()
  })

  afterEach(async () => {
    await api.app.close()
  })

  it.each([
    ['empty', { question: '' }, 'Write a question first.'],
    ['blank', { question: ' \n\t ' }, 'Write a question first.'],
    ['missing', {}, 'Write a question first.'],
    ['not text', { question: 42 }, 'Write a question first.'],
    ['too long', { question: 'q'.repeat(2001) }, 'A question can be at most 2,000 characters long.'],
  ])('refuses a Question %s, starting nothing', async (_name, body, message) => {
    await request(api.server)
      .post(`/api/conversations/${CONVERSATION_ID}/questions`)
      .send(body)
      .expect(422, { code: 'invalid_argument', message })
    expect(api.chat.ask).not.toHaveBeenCalled()
  })
})
