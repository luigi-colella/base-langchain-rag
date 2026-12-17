import createWrapper from '@cloudscape-design/components/test-utils/dom'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import type { FakeApi } from '../fakeApi.ts'
import { present } from '../render.tsx'

// What the chat tests do on the page, as a user does.

/** A stored Conversation, listed in the navigation, with one answered Question. */
export function storedConversation(api: FakeApi, id: string, title = 'Opening hours'): void {
  api.conversations = [
    ...api.conversations,
    { id, title, created_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:05:00Z' },
  ]
  api.chat.seed(id, [{ question: 'When does it open?', answer: 'At nine.' }])
}

/** Ask a Question as another tab would, before the page opens. */
export async function askedElsewhere(api: FakeApi, conversationId: string, question: string): Promise<void> {
  const response = await api.fetch(`http://localhost/api/conversations/${conversationId}/questions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question }),
  })
  expect(response.status).toBe(202)
}

export function ask(question: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: 'Question' }), { target: { value: question } })
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
}

export function answers(): HTMLElement[] {
  return screen.queryAllByRole('group', { name: 'Answer' })
}

export function lastAnswer() {
  return within(present(answers().at(-1)))
}

/** Wait until the last Answer is complete: it shows its status. */
export async function answered(status = 'Supported') {
  await waitFor(() => {
    expect(lastAnswer().getByText(status, { exact: true })).toBeInTheDocument()
  })
  return lastAnswer()
}

/** Citation popovers are rendered in a portal, outside their paragraph. */
const PORTAL = { renderWithPortal: true }

/** Open the popover of a citation marker; return its header and content. */
export async function openCitation(trigger: HTMLElement) {
  fireEvent.click(trigger)
  return waitFor(() => {
    const opened = createWrapper()
      .findAllPopovers()
      .find((popover) => popover.findContent(PORTAL) !== null)
    return {
      header: present(opened?.findHeader(PORTAL)).getElement(),
      content: within(present(opened?.findContent(PORTAL)).getElement()),
    }
  })
}

/** Open the confirmation dialog of a deletion from the page header. */
export async function confirmDeletion() {
  const button = await screen.findByRole('button', { name: 'Delete' })
  await waitFor(() => {
    expect(button).toBeEnabled()
  })
  fireEvent.click(button)
  return within(present(createWrapper().findModal()).getElement())
}

/** Wait until a new Conversation, other than `previous`, is open. */
export async function newConversationOpened(previous: string): Promise<void> {
  await waitFor(() => {
    expect(window.location.pathname).toMatch(/^\/chat\/[0-9a-f-]{36}$/)
    expect(window.location.pathname).not.toBe(`/chat/${previous}`)
  })
  expect(await screen.findByText('Ask a question about your documents')).toBeInTheDocument()
}
