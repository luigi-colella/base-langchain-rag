import { screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { api, send } from '../../../src/client/api/client.ts'
import { askedElsewhere } from '../chat/page.ts'
import { FakeApi, json, refusal } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'

// FM-57: the browser cannot reach the api, or gets an answer that is not one of its refusals.

function answering(response: Response | Error) {
  vi.stubGlobal('fetch', () => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)))
  return send(api.GET('/api/documents'))
}

test('explains a response that is not a refusal of the api', async () => {
  await expect(answering(new Response('<html>Bad gateway</html>', { status: 502 }))).rejects.toMatchObject({
    status: 502,
    code: 'unexpected_response',
    message: 'The request failed (HTTP 502). Please try again.',
  })
  await expect(answering(json(['not', 'an', 'error body'], 500))).rejects.toMatchObject({ code: 'unexpected_response' })
})

test('explains a body refused by a proxy for its size', async () => {
  await expect(answering(new Response(null, { status: 413 }))).rejects.toMatchObject({
    status: 413,
    message: 'File exceeds 5 MB',
  })
})

test('says when the service cannot be reached', async () => {
  await expect(answering(new TypeError('Failed to fetch'))).rejects.toMatchObject({
    status: 0,
    code: 'unreachable',
    message: 'The service could not be reached. Check your connection and try again.',
  })
})

test('says the service could not be reached when the events of an answer are refused, and does not follow them again', async () => {
  const CONVERSATION = '20000000-0000-4000-8000-000000000057'
  const fake = new FakeApi()
  fake.chat.seed(CONVERSATION, [{ question: 'When does it open?', answer: 'At nine.' }])
  fake.chat.hold()
  await askedElsewhere(fake, CONVERSATION, 'And when does it close?')
  fake.on('GET', /\/events$/, () => refusal(503, 'database_error', 'Please try again.'))
  renderApp(fake, `/chat/${CONVERSATION}`)

  expect(await screen.findByText('The question was not answered')).toBeInTheDocument()
  expect(screen.getByText('The service could not be reached. Check your connection and try again.')).toBeInTheDocument()
  expect(screen.getAllByRole('group', { name: 'Your question' }).at(-1)).toHaveTextContent('And when does it close?')
  expect(screen.queryByText('Generating an answer')).not.toBeInTheDocument()
  expect(fake.requests('GET', /\/events$/)).toHaveLength(1)
  fake.chat.resume()
})
