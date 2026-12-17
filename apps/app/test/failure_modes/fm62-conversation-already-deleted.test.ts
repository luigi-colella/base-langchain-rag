/** FM-62: deleting a Conversation already deleted (from another tab) is refused with 404; nothing changes. */
import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { Refusal } from '../../src/server/common/api-error.js'
import { apiApp } from '../server/api/api-app.js'
import { conversationsOver } from '../support/database-fake.js'

const ID = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d'

describe('FM-62: Conversation already deleted', () => {
  let api: Awaited<ReturnType<typeof apiApp>> | undefined

  afterEach(async () => {
    await api?.app.close()
  })

  it('refuses a second deletion, changing nothing', async () => {
    const { service, query } = conversationsOver([
      ['SELECT * FROM conversations', [{ id: ID, title: '', created_at: new Date(), deleted_at: new Date() }]],
    ])
    await expect(service.delete(ID)).rejects.toEqual(Refusal.conversationDeleted())
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('answers 404 conversation_deleted', async () => {
    api = await apiApp()
    api.conversations.delete.mockRejectedValue(Refusal.conversationDeleted())
    await request(api.server)
      .delete(`/api/conversations/${ID}`)
      .expect(404, { code: 'conversation_deleted', message: 'This conversation was deleted.' })
  })
})
