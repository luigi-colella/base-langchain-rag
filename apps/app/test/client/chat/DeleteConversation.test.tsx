import createWrapper from '@cloudscape-design/components/test-utils/dom'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { FakeApi, refusal } from '../fakeApi.ts'
import { present, renderApp } from '../render.tsx'
import { confirmDeletion, newConversationOpened, storedConversation } from './page.ts'

const CONVERSATION = '20000000-0000-4000-8000-000000000002'
const OTHER = '20000000-0000-4000-8000-000000000003'

describe('deleting a conversation', () => {
  test('asks first, then deletes it, opens a new one and drops it from the list', async () => {
    const api = new FakeApi()
    storedConversation(api, CONVERSATION)
    storedConversation(api, OTHER, 'Parking')
    const { wrapper } = renderApp(api, `/chat/${CONVERSATION}`)
    await screen.findByText('At nine.')

    const confirm = await confirmDeletion()

    expect(confirm.getByText('Delete conversation?')).toBeInTheDocument()
    expect(confirm.getByText('Opening hours')).toBeInTheDocument()
    expect(confirm.queryByText('The answer being written is stopped.')).not.toBeInTheDocument()
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }))

    await newConversationOpened(CONVERSATION)
    expect(api.requests('DELETE', new RegExp(`/api/conversations/${CONVERSATION}$`))).toHaveLength(1)
    expect(await screen.findByText('Opening hours deleted')).toBeInTheDocument()
    const navigation = present(wrapper.findSideNavigation()).getElement()
    await waitFor(() => {
      expect(within(navigation).queryByText('Opening hours')).not.toBeInTheDocument()
    })
    expect(within(navigation).getByText('Parking')).toBeInTheDocument()
  })

  test('keeps it when the dialog is cancelled', async () => {
    const api = new FakeApi()
    storedConversation(api, CONVERSATION)
    renderApp(api, `/chat/${CONVERSATION}`)
    await screen.findByText('At nine.')

    const confirm = await confirmDeletion()
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(createWrapper().findModal()).toBeNull()
    })
    expect(api.requests('DELETE', /\/api\/conversations\//)).toHaveLength(0)
    expect(screen.getByText('At nine.')).toBeInTheDocument()
  })

  test('is not offered before the first question is asked', async () => {
    renderApp(new FakeApi(), `/chat/${CONVERSATION}`)

    await screen.findByText('Ask a question about your documents')

    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
  })

  test('keeps the conversation and gives the reason when the deletion fails', async () => {
    const api = new FakeApi()
    storedConversation(api, CONVERSATION)
    api.on('DELETE', /\/api\/conversations\//, () =>
      refusal(503, 'database_error', 'The request could not be completed and nothing was changed. Please try again.'),
    )
    renderApp(api, `/chat/${CONVERSATION}`)
    await screen.findByText('At nine.')

    fireEvent.click((await confirmDeletion()).getByRole('button', { name: 'Delete' }))

    expect(await screen.findByText('The conversation was not deleted')).toBeInTheDocument()
    expect(
      screen.getByText('The request could not be completed and nothing was changed. Please try again.'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(createWrapper().findModal()).toBeNull()
    })
    expect(window.location.pathname).toBe(`/chat/${CONVERSATION}`)
    expect(screen.getByText('At nine.')).toBeInTheDocument()
  })
})
