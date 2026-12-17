import { focusManager } from '@tanstack/react-query'
import { screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { askedElsewhere, storedConversation } from '../chat/page.ts'
import { FakeApi } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'

// FM-64: a client follows a Conversation's event stream when it is deleted.

const CONVERSATION = '20000000-0000-4000-8000-000000000064'

test('a page following an answer says the conversation was deleted when another tab deletes it', async () => {
  const api = new FakeApi()
  api.chat.seed(CONVERSATION, [])
  api.chat.hold()
  await askedElsewhere(api, CONVERSATION, 'When does it open?')
  renderApp(api, `/chat/${CONVERSATION}`)
  expect(await screen.findByText('Generating an answer')).toBeInTheDocument()

  api.chat.delete(CONVERSATION)

  expect(await screen.findByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeInTheDocument()
  api.chat.resume()
})

test('a page open in another tab says it was deleted when the tab is shown again', async () => {
  const api = new FakeApi()
  storedConversation(api, CONVERSATION)
  renderApp(api, `/chat/${CONVERSATION}`)
  await screen.findByText('At nine.')

  api.chat.delete(CONVERSATION)
  focusManager.setFocused(false)
  focusManager.setFocused(true)

  expect(await screen.findByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeInTheDocument()
  focusManager.setFocused(undefined)
})
