import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { answered, openCitation } from '../chat/page.ts'
import { FakeApi } from '../fakeApi.ts'
import { aDeletedCitation } from '../fakeChat.ts'
import { renderApp } from '../render.tsx'

// FM-29: a Conversation cites a deleted Document.

const CONVERSATION = '20000000-0000-4000-8000-000000000029'

test('labels the citation, gives the deletion date, and asks the question again', async () => {
  const api = new FakeApi()
  api.chat.seed(CONVERSATION, [
    { question: 'When does it open?', answer: 'At nine [1].', info: { citations: [aDeletedCitation()] } },
  ])
  api.chat.answerWith({ kind: 'answer', text: 'Not found in your documents.', status: 'not_found', modelName: null })
  renderApp(api, `/chat/${CONVERSATION}`)

  expect(await screen.findByText('This answer cites a deleted document')).toBeInTheDocument()
  const { header, content } = await openCitation(screen.getByRole('button', { name: '[1]' }))
  expect(header).toHaveTextContent('Deleted document')
  expect(
    content.getByText('This document was deleted on Dec 6, 2026, 10:00 AM. Its text is no longer available.'),
  ).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Ask again with current documents' }))

  await answered('Not found')
  expect(api.chat.asked).toEqual(['When does it open?'])
  expect(screen.getAllByRole('group', { name: 'Your question' })).toHaveLength(2)
})

test('says the document was deleted when the date is unknown', async () => {
  const api = new FakeApi()
  const citation = aDeletedCitation({ document_deleted_at: null })
  api.chat.seed(CONVERSATION, [{ question: 'When?', answer: 'At nine [1].', info: { citations: [citation] } }])
  renderApp(api, `/chat/${CONVERSATION}`)

  const { content } = await openCitation(await screen.findByRole('button', { name: '[1]' }))

  expect(content.getByText('This document was deleted. Its text is no longer available.')).toBeInTheDocument()
})
