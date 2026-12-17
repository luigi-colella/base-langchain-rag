import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { confirmDeletion, newConversationOpened, storedConversation } from '../chat/page.ts'
import { FakeApi, refusal } from '../fakeApi.ts'
import { DELETED_MESSAGE } from '../fakeChat.ts'
import { renderApp } from '../render.tsx'

// FM-62: a Conversation is deleted again, already deleted (for example from another tab).

const CONVERSATION = '20000000-0000-4000-8000-000000000062'

test('says so and opens a new conversation', async () => {
  const api = new FakeApi()
  storedConversation(api, CONVERSATION)
  api.on('DELETE', /\/api\/conversations\//, () => refusal(404, 'conversation_deleted', DELETED_MESSAGE))
  renderApp(api, `/chat/${CONVERSATION}`)
  await screen.findByText('At nine.')

  fireEvent.click((await confirmDeletion()).getByRole('button', { name: 'Delete' }))

  await newConversationOpened(CONVERSATION)
  expect(await screen.findByText('This conversation was already deleted')).toBeInTheDocument()
})
