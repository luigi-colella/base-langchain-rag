import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { FakeApi, json, refusal } from '../fakeApi.ts'
import { present, renderApp } from '../render.tsx'

// Following an Answer over the Conversation's Server-Sent Events (docs/architecture.md#streaming).

const CONVERSATION = '20000000-0000-4000-8000-000000000004'

function lastAnswer() {
  return within(present(screen.queryAllByRole('group', { name: 'Answer' }).at(-1)))
}

async function answered(status = 'Supported') {
  await waitFor(() => {
    expect(lastAnswer().getByText(status, { exact: true })).toBeInTheDocument()
  })
  return lastAnswer()
}

/** Ask a Question as another tab would, before the page opens. */
async function askedElsewhere(api: FakeApi, question: string) {
  const response = await api.fetch(`http://localhost/api/conversations/${CONVERSATION}/questions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question }),
  })
  expect(response.status).toBe(202)
}

describe('an answer being written', () => {
  test('is followed by a page opened meanwhile, from its first token', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [{ question: 'When does it open?', answer: 'At nine.' }])
    api.chat.hold('before-signals')
    await askedElsewhere(api, 'And when does it close?')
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

  test('resumes after the last event received when the connection drops, nothing missed or twice (FM-33)', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [])
    api.chat.hold('before-signals')
    await askedElsewhere(api, 'When does it open?')
    renderApp(api, `/chat/${CONVERSATION}`)
    await waitFor(() => {
      expect(lastAnswer().getByText('It opens at nine [1].')).toBeInTheDocument()
    })

    api.chat.dropStreams(CONVERSATION)
    await waitFor(() => {
      expect(api.chat.lastEventIds).toHaveLength(2)
    })
    api.chat.resume()

    const answer = await answered()
    expect(api.chat.lastEventIds[1]).toMatch(/:4$/)
    expect(answer.getByText('It opens at nine [1].')).toBeInTheDocument()
  })

  test('says the conversation was deleted when another tab deletes it (FM-64)', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [])
    api.chat.hold()
    await askedElsewhere(api, 'When does it open?')
    renderApp(api, `/chat/${CONVERSATION}`)
    expect(await screen.findByText('Generating an answer')).toBeInTheDocument()

    api.chat.delete(CONVERSATION)

    expect(await screen.findByRole('heading', { level: 1, name: 'Conversation deleted' })).toBeInTheDocument()
    api.chat.resume()
  })

  test('says the service could not be reached when its events are refused, and is not followed again', async () => {
    const api = new FakeApi()
    api.chat.seed(CONVERSATION, [{ question: 'When does it open?', answer: 'At nine.' }])
    api.chat.hold()
    await askedElsewhere(api, 'And when does it close?')
    api.on('GET', /\/events$/, () => refusal(503, 'database_error', 'Please try again.'))
    renderApp(api, `/chat/${CONVERSATION}`)

    expect(await screen.findByText('The question was not answered')).toBeInTheDocument()
    expect(
      screen.getByText('The service could not be reached. Check your connection and try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Generating an answer')).not.toBeInTheDocument()
    expect(api.requests('GET', /\/events$/)).toHaveLength(1)
    api.chat.resume()
  })

  test('shows the signals of an answer that arrive without text', async () => {
    const api = new FakeApi()
    api.chat.hold('before-signals')
    api.chat.answerWith({ kind: 'answer', text: '', status: 'not_found', modelName: null })
    api.chat.seed(CONVERSATION, [])
    await askedElsewhere(api, 'What is the capital of Atlantis?')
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
