import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ask, confirmDeletion, newConversationOpened } from '../chat/page.ts'
import { FakeApi } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'

// FM-61: a Conversation is deleted while one of its Questions is being answered.

const CONVERSATION = '20000000-0000-4000-8000-000000000061'

test('says the answer being written is stopped, then deletes the conversation', async () => {
  const api = new FakeApi()
  api.chat.hold()
  renderApp(api, `/chat/${CONVERSATION}`)
  await screen.findByText('Ask a question about your documents')
  ask('When does it open?')
  await screen.findByText('Generating an answer')

  const confirm = await confirmDeletion()

  expect(confirm.getByText('When does it open?')).toBeInTheDocument()
  expect(confirm.getByText('The answer being written is stopped.')).toBeInTheDocument()
  fireEvent.click(confirm.getByRole('button', { name: 'Delete' }))

  await newConversationOpened(CONVERSATION)
  expect(await screen.findByText('When does it open? deleted')).toBeInTheDocument()
  api.chat.resume()
})
