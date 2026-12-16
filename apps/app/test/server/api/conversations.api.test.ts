import request from 'supertest'
import { concat, of, throwError } from 'rxjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Refusal } from '../../../src/server/common/api-error.js'
import type { ChatEvent } from '../../../src/server/chat/dto/chat-event.dto.js'
import { apiApp } from './api-app.js'

const CONVERSATION_ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'
const RUN_ID = '1f2e3d4c-5b6a-4978-8a6b-5c4d3e2f1a0b'
const ANSWER_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d'

const summary = {
  id: CONVERSATION_ID,
  title: 'What is RAG?',
  created_at: '2026-12-16T10:00:00.000Z',
  updated_at: '2026-12-16T10:01:00.000Z',
}

describe('conversations API', () => {
  let api: Awaited<ReturnType<typeof apiApp>>

  beforeEach(async () => {
    api = await apiApp()
  })

  afterEach(async () => {
    await api.app.close()
  })

  it('lists the recent Conversations', async () => {
    api.conversations.recent.mockResolvedValue([summary])
    await request(api.server).get('/api/conversations').expect(200, [summary])
  })

  it('returns a Conversation', async () => {
    api.conversations.summary.mockResolvedValue(summary)
    await request(api.server).get(`/api/conversations/${CONVERSATION_ID}`).expect(200, summary)
  })

  it('answers 404 conversation_deleted for a deleted Conversation', async () => {
    api.conversations.summary.mockRejectedValue(Refusal.conversationDeleted())
    await request(api.server)
      .get(`/api/conversations/${CONVERSATION_ID}`)
      .expect(404, { code: 'conversation_deleted', message: 'This conversation was deleted.' })
  })

  it('returns the stored messages and the Question being answered', async () => {
    const messages = {
      messages: [
        { id: RUN_ID, kind: 'question', content: 'What is RAG?', created_at: summary.created_at, answer: null },
      ],
      active_run: null,
    }
    api.conversations.messages.mockResolvedValue(messages)
    await request(api.server).get(`/api/conversations/${CONVERSATION_ID}/messages`).expect(200, messages)
  })

  it('deletes a Conversation', async () => {
    api.conversations.delete.mockResolvedValue(undefined)
    await request(api.server).delete(`/api/conversations/${CONVERSATION_ID}`).expect(204)
    expect(api.conversations.delete).toHaveBeenCalledWith(CONVERSATION_ID)
  })
})

describe('chat API', () => {
  let api: Awaited<ReturnType<typeof apiApp>>

  beforeEach(async () => {
    api = await apiApp()
  })

  afterEach(async () => {
    await api.app.close()
  })

  describe('questions', () => {
    const accepted = { run_id: RUN_ID, question_id: CONVERSATION_ID, answer_id: ANSWER_ID }

    it('answers 202 with the run, the Question trimmed', async () => {
      api.chat.ask.mockResolvedValue(accepted)
      await request(api.server)
        .post(`/api/conversations/${CONVERSATION_ID}/questions`)
        .send({ question: '  What is RAG?\n' })
        .expect(202, accepted)
      expect(api.chat.ask).toHaveBeenCalledWith(CONVERSATION_ID, 'What is RAG?')
    })

    it('accepts a Question of 2,000 characters', async () => {
      api.chat.ask.mockResolvedValue(accepted)
      await request(api.server)
        .post(`/api/conversations/${CONVERSATION_ID}/questions`)
        .send({ question: 'q'.repeat(2000) })
        .expect(202)
    })

    describe('FM-53: invalid Question', () => {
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

    it('FM-55: refuses a Question while another is answered', async () => {
      api.chat.ask.mockRejectedValue(Refusal.answerInProgress())
      await request(api.server)
        .post(`/api/conversations/${CONVERSATION_ID}/questions`)
        .send({ question: 'Again?' })
        .expect(409, {
          code: 'answer_in_progress',
          message: 'A question is already being answered in this conversation. Wait for its answer, then ask again.',
        })
    })

    it('FM-63: refuses a Question in a deleted Conversation', async () => {
      api.chat.ask.mockRejectedValue(Refusal.questionInDeletedConversation())
      await request(api.server)
        .post(`/api/conversations/${CONVERSATION_ID}/questions`)
        .send({ question: 'Still there?' })
        .expect(422, { code: 'invalid_argument', message: 'This conversation was deleted.' })
    })
  })

  describe('events', () => {
    const events: ChatEvent[] = [
      { id: `${RUN_ID}:0`, type: 'token', data: { run_id: RUN_ID, message_id: ANSWER_ID, text: 'RAG ' } },
      { id: `${RUN_ID}:1`, type: 'completed', data: { run_id: RUN_ID } },
    ]

    it('streams the events as Server-Sent Events, with their type and id', async () => {
      api.chat.events.mockResolvedValue(of(...events))
      const response = await request(api.server).get(`/api/conversations/${CONVERSATION_ID}/events`).expect(200)
      expect(response.headers['content-type']).toMatch(/^text\/event-stream/)
      expect(response.text).toContain(
        `event: token\nid: ${RUN_ID}:0\ndata: ${JSON.stringify(events[0]?.data)}\n\n`,
      )
      expect(response.text).toContain(`event: completed\nid: ${RUN_ID}:1\ndata: {"run_id":"${RUN_ID}"}\n\n`)
      expect(api.chat.events).toHaveBeenCalledWith(CONVERSATION_ID, undefined)
    })

    it('passes Last-Event-ID on, to replay the current run after it', async () => {
      api.chat.events.mockResolvedValue(of())
      await request(api.server)
        .get(`/api/conversations/${CONVERSATION_ID}/events`)
        .set('Last-Event-ID', `${RUN_ID}:0`)
        .expect(200)
      expect(api.chat.events).toHaveBeenCalledWith(CONVERSATION_ID, `${RUN_ID}:0`)
    })

    it('FM-64: refuses the stream of a deleted Conversation with 404', async () => {
      api.chat.events.mockRejectedValue(Refusal.conversationDeleted())
      await request(api.server)
        .get(`/api/conversations/${CONVERSATION_ID}/events`)
        .expect(404, { code: 'conversation_deleted', message: 'This conversation was deleted.' })
    })

    it('answers a stream that fails at once with internal_error', async () => {
      api.chat.events.mockResolvedValue(throwError(() => new Error('lost')))
      await request(api.server)
        .get(`/api/conversations/${CONVERSATION_ID}/events`)
        .expect(500, { code: 'internal_error', message: 'The request failed. Please try again.' })
    })

    it('ends a stream that fails after its first events', async () => {
      api.chat.events.mockResolvedValue(concat(of(...events.slice(0, 1)), throwError(() => new Error('lost'))))
      const response = await request(api.server).get(`/api/conversations/${CONVERSATION_ID}/events`).expect(200)
      expect(response.text).toContain('event: token')
    })
  })
})
