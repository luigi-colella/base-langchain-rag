/**
 * FM-64: a client follows a Conversation's event stream when it is deleted: the server ends the
 * stream, and the client's reconnection gets 404 `conversation_deleted`.
 */
import { get, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { configureApp } from '../../src/server/app.setup.js'
import { ChatController } from '../../src/server/chat/chat.controller.js'
import { ChatService } from '../../src/server/chat/chat.service.js'
import { ConversationsController } from '../../src/server/conversations/conversations.controller.js'
import { CONVERSATION_ID, harnessModule } from '../support/chat-harness.js'
import { fakeGraph, ScriptedChatModel } from '../support/rag-fakes.js'

function follow(url: string): Promise<IncomingMessage> {
  return new Promise((resolve) => get(url, resolve))
}

function bodyOf(response: IncomingMessage, until: (text: string) => boolean): Promise<string> {
  return new Promise((resolve) => {
    let text = ''
    const check = (): void => {
      if (until(text)) {
        resolve(text)
      }
    }
    response.on('data', (chunk: Buffer) => {
      text += chunk.toString()
      check()
    })
    response.on('end', () => {
      resolve(text)
    })
  })
}

describe('FM-64: stream of a deleted Conversation', () => {
  let app: NestExpressApplication | undefined

  afterEach(async () => {
    await app?.close()
  })

  it('ends the open stream on deletion, then refuses the reconnection with 404', async () => {
    const model = new ScriptedChatModel(['Never finished [1].'], { gated: true })
    const { imports, providers } = harnessModule(fakeGraph(model))
    const moduleRef = await Test.createTestingModule({
      imports,
      providers,
      controllers: [ChatController, ConversationsController],
    }).compile()
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }), 'loopback')
    await app.listen(0, '127.0.0.1')
    const { port } = app.getHttpServer().address() as AddressInfo
    const base = `http://127.0.0.1:${String(port)}/api/conversations/${CONVERSATION_ID}`

    const streaming = follow(`${base}/events`)
    await request(app.getHttpServer()).post(`/api/conversations/${CONVERSATION_ID}/questions`).send({ question: 'Why?' }).expect(202)
    const response = await streaming
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toMatch(/^text\/event-stream/)
    await bodyOf(response, (text) => text.includes('event: token'))

    const ended = bodyOf(response, () => false)
    await request(app.getHttpServer()).delete(`/api/conversations/${CONVERSATION_ID}`).expect(204)
    expect(await ended).toContain('event: error')
    expect(response.complete).toBe(true)

    await request(app.getHttpServer())
      .get(`/api/conversations/${CONVERSATION_ID}/events`)
      .expect(404, { code: 'conversation_deleted', message: 'This conversation was deleted.' })
    expect(moduleRef.get(ChatService)).toBeInstanceOf(ChatService)
  })
})
