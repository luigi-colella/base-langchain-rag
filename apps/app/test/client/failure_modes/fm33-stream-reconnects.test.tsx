import { waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { answered, askedElsewhere, lastAnswer } from '../chat/page.ts'
import { FakeApi } from '../fakeApi.ts'
import { renderApp } from '../render.tsx'

// FM-33: the streaming client disconnects and reconnects.

const CONVERSATION = '20000000-0000-4000-8000-000000000033'

test('resumes after the last event received when the connection drops, nothing missed or twice', async () => {
  const api = new FakeApi()
  api.chat.seed(CONVERSATION, [])
  api.chat.hold('before-signals')
  await askedElsewhere(api, CONVERSATION, 'When does it open?')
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
  // The five words of the Answer were the run's events 0 to 4.
  expect(api.chat.lastEventIds).toEqual([null, expect.stringMatching(/:4$/)])
  expect(answer.getByText('It opens at nine [1].')).toBeInTheDocument()
})
