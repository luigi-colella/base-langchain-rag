import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ask, newConversationOpened, storedConversation } from '../chat/page.ts'
import { FakeApi } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'

// FM-63: a Question is asked in a deleted Conversation (a stale tab, an old link).

const CONVERSATION = '20000000-0000-4000-8000-000000000063'

test('opened from an old link, it says it was deleted and offers a new one', async () => {
  const api = new FakeApi()
  storedConversation(api, CONVERSATION)
  api.chat.delete(CONVERSATION)
  renderApp(api, `/chat/${CONVERSATION}`)

  expect(await screen.findByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeInTheDocument()
  expect(screen.getByText('This conversation was deleted. Its questions and answers no longer exist.')).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'New conversation' }))

  await newConversationOpened(CONVERSATION)
})

test('open in a stale tab, it says it was deleted when a question is refused', async () => {
  const api = new FakeApi()
  storedConversation(api, CONVERSATION)
  renderApp(api, `/chat/${CONVERSATION}`)
  await screen.findByText('At nine.')
  api.chat.delete(CONVERSATION)

  ask('And on Sunday?')

  expect(await screen.findByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeInTheDocument()
})
