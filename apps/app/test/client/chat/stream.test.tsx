import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { FakeApi, json } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'
import { answered, askedElsewhere, lastAnswer } from './page.ts'

// Following an Answer over the Conversation's Server-Sent Events (docs/architecture.md#streaming).

const CONVERSATION = '20000000-0000-4000-8000-000000000004'

describe('an answer being written', () => {
  test('is followed by a page opened meanwhile, from its first token', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [{ question: 'When does it open?', answer: 'At nine.' }])
    api.chat.hold('before-signals')
    await askedElsewhere(api, CONVERSATION, 'And when does it close?')
    renderApp(api, `/chat/${CONVERSATION}`)

    await waitFor(() => {
      expect(lastAnswer().getByText('It opens at nine [1].')).toBeInTheDocument()
    })
    expect(screen.getAllByRole('group', { name: 'Your question' }).at(-1)).toHaveTextContent('And when does it close?')
    expect(api.chat.lastEventIds).toEqual([null])

    api.chat.resume()

    await answered()
    expect(screen.getAllByRole('group', { name: 'Your question' })).toHaveLength(2)
  })

  test('ignores the events of a run it does not follow', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [])
    api.chat.hold()
    await askedElsewhere(api, CONVERSATION, 'When does it open?')
    renderApp(api, `/chat/${CONVERSATION}`)
    expect(await screen.findByText('Generating an answer')).toBeInTheDocument()

    api.chat.publishStray(CONVERSATION)
    api.chat.resume()

    const answer = await answered()
    expect(answer.getByText('It opens at nine [1].')).toBeInTheDocument()
    expect(screen.queryByText(/Stray/)).not.toBeInTheDocument()
  })

  test('shows the signals of an answer that arrive without text', async () => {
    const api = new FakeApi()
    api.chat.hold('before-signals')
    api.chat.answerWith({ kind: 'answer', text: '', status: 'not_found', modelName: null })
    api.chat.seed(CONVERSATION, [])
    await askedElsewhere(api, CONVERSATION, 'What is the capital of Atlantis?')
    renderApp(api, `/chat/${CONVERSATION}`)
    expect(await screen.findByText('Generating an answer')).toBeInTheDocument()

    api.chat.resume()

    await answered('Not found')
  })
})

describe('a conversation that cannot be loaded', () => {
  test('gives the reason', async () => {
    const api = new FakeApi()
    api.on('GET', /\/messages$/, () => json({ detail: 'Not here' }, 404))
    renderApp(api, `/chat/${CONVERSATION}`)

    expect(await screen.findByText('The conversation could not be loaded')).toBeInTheDocument()
    expect(screen.getByText('The request failed (HTTP 404). Please try again.')).toBeInTheDocument()
  })
})
